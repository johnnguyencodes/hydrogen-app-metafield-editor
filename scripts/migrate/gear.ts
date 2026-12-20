// P4 PR 3: turns the storefront's gear SEO data (camera bodies, lenses, film
// stocks, film formats) plus the gear Shopify already has into content/gear/*.md.
//
// Run: npx tsx scripts/migrate/gear.ts <storefront-repo-path> [--fetch-shopify]
// The Shopify gear (handle, display name, updatedAt) is read from the committed
// snapshot scripts/migrate/out/gear-shopify.json so re-runs are byte-identical.
// --fetch-shopify refreshes that snapshot with a read-only Admin query first.
import "dotenv/config";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { GEAR_TYPES } from "../../schema/definitions";
import { loadGear } from "../../src/content/gear";
import { loadPhotos } from "../../src/content/photos";
import { buildGear, type PhotoRef, type ShopifyGear } from "./gearBuild";
import { writeGearFiles } from "./gearFiles";
import { parseSeoSource, seoFiles } from "./gearSeo";

const CONTENT_ROOT = "content";
// The storefront SEO data has a typo for the Nikkor 80-200mm lens: its
// relativeUrlPath says nikkor-80mm-105mm-f4-ais, but the live route (and so the
// URL, which gear keeps) is /photography/film-and-gear/nikkor-80mm-200mm-f4-ais.
const HANDLE_OVERRIDES: Record<string, string> = {
  "nikkor-80mm-105mm-f4-ais": "nikkor-80mm-200mm-f4-ais",
};

const SNAPSHOT_PATH = "scripts/migrate/out/gear-shopify.json";

async function fetchShopifyGear(): Promise<ShopifyGear[]> {
  const { adminRequest } = await import("../../src/lib/admin");
  type Result = {
    metaobjects: {
      nodes: { handle: string; updatedAt: string; displayName: string }[];
    };
  };
  const all: ShopifyGear[] = [];
  for (const type of GEAR_TYPES) {
    const result = await adminRequest<Result>(
      `query($type: String!) { metaobjects(type: $type, first: 100) { nodes { handle updatedAt displayName } } }`,
      { type },
    );
    for (const node of result.metaobjects.nodes) {
      all.push({ type, handle: node.handle, displayName: node.displayName, updatedAt: node.updatedAt });
    }
  }
  return all.sort((a, b) =>
    a.type !== b.type
      ? GEAR_TYPES.indexOf(a.type) - GEAR_TYPES.indexOf(b.type)
      : a.handle < b.handle ? -1 : a.handle > b.handle ? 1 : 0,
  );
}

async function main(): Promise<void> {
  const storefront = process.argv[2];
  if (storefront === undefined || storefront.startsWith("--")) {
    throw new Error("usage: gear.ts <storefront-repo-path> [--fetch-shopify]");
  }
  if (process.argv.includes("--fetch-shopify")) {
    mkdirSync(path.dirname(SNAPSHOT_PATH), { recursive: true });
    writeFileSync(SNAPSHOT_PATH, JSON.stringify(await fetchShopifyGear(), null, 2) + "\n");
  }
  const shopify = JSON.parse(readFileSync(SNAPSHOT_PATH, "utf8")) as ShopifyGear[];

  const seo = seoFiles(path.join(storefront, "app/lib")).flatMap((file) =>
    parseSeoSource(readFileSync(file, "utf8")).map((entry) => ({
      ...entry,
      handle: HANDLE_OVERRIDES[entry.handle] ?? entry.handle,
    })),
  );
  const loaded = loadPhotos(`${CONTENT_ROOT}/`);
  const photos: PhotoRef[] = loaded.map((p) => ({
    handle: p.handle, date: p.date, source: p.source,
    camera: p.camera, lens: p.lens, film: p.film, format: p.format,
  }));

  const { gear, report, problems } = buildGear(seo, shopify, photos);
  for (const row of report) {
    console.log(
      `${row.type.padEnd(10)} ${row.handle.padEnd(34)} plan=${row.inPlan ? "y" : "n"} shopify=${row.inShopify ? "y" : "n"} photos=${row.photoCount} date=${row.dateSource}`,
    );
  }
  for (const line of problems) console.log(`PROBLEM ${line}`);
  console.log(`gear files: ${gear.length}`);

  const result = writeGearFiles(CONTENT_ROOT, gear);
  console.log(`written ${result.written}, unchanged ${result.unchanged}`);
  loadGear(new Set(loaded.map((p) => p.handle)), `${CONTENT_ROOT}/`); // throws if any file fails the P2 parser
}

if (process.argv[1]?.endsWith("gear.ts")) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
