// P4 PR 1: turns the old product-data photos (photography + plant images) into
// content/photos/**.md, writes the photo map for the plants migration, and
// seeds .sync/state.json with each photo's existing Shopify file ID.
//
// Run: npx tsx scripts/migrate/photos.ts [--no-state]
// Read-only against Shopify (one files query). Safe to re-run: same output.
import "dotenv/config";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { adminRequest } from "../../src/lib/admin";
import { loadPhotos } from "../../src/content/photos";
import { loadState, saveState } from "../../src/sync/state";
import { writePhotoFiles } from "./photoFiles";
import { fetchFiles, seedFileIds } from "./photoState";
import {
  buildPhotos,
  type MapEntry,
  type SourcePhotography,
  type SourcePlant,
} from "./photosBuild";

const CONTENT_ROOT = "content";
const MAP_PATH = "scripts/migrate/out/photo-map.json";

function readJsonDir<T>(dir: string): T[] {
  return readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => JSON.parse(readFileSync(path.join(dir, name), "utf8")) as T);
}

/** The map as plants PR 2 reads it: per plant, handles in carousel/journal order. */
export function renderMap(map: MapEntry[]): string {
  const byPlant: Record<string, { carousel: string[]; journal: string[] }> = {};
  for (const entry of map) {
    const plant = (byPlant[entry.plant] ??= { carousel: [], journal: [] });
    plant[entry.role].push(entry.handle);
  }
  const sorted = Object.fromEntries(
    Object.entries(byPlant).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
  return JSON.stringify({ version: 1, entries: map, byPlant: sorted }, null, 2) + "\n";
}

async function main(): Promise<void> {
  const noState = process.argv.includes("--no-state");
  const photography = readJsonDir<SourcePhotography>("product-data/photography/photos");
  const plants = readJsonDir<SourcePlant>("product-data/plants");
  const { photos, map, problems, skipped } = buildPhotos(photography, plants);

  const photographyCount = photos.filter((p) => p.kind === "photography").length;
  const plantCount = photos.length - photographyCount;
  console.log(`photography photos: ${photographyCount} (source files: ${photography.length})`);
  console.log(`plant images:       ${plantCount}`);
  console.log(`total content files: ${photos.length}`);
  for (const line of problems) console.log(`PROBLEM ${line}`);
  for (const line of skipped) console.log(`SKIPPED ${line}`);

  const result = writePhotoFiles(CONTENT_ROOT, photos);
  console.log(`content files written ${result.written}, unchanged ${result.unchanged}`);
  loadPhotos(`${CONTENT_ROOT}/`); // throws if any file fails the P2 parser

  mkdirSync(path.dirname(MAP_PATH), { recursive: true });
  writeFileSync(MAP_PATH, renderMap(map));
  console.log(`map: ${MAP_PATH} (${map.length} entries)`);

  if (noState) return;
  const files = await fetchFiles(adminRequest);
  const seeded = seedFileIds(await loadState(), photos, files);
  await saveState(seeded.state);
  console.log(`state: ${seeded.matched.length} file IDs seeded, ${seeded.unmatched.length} unmatched`);
  for (const handle of seeded.unmatched) console.log(`UNMATCHED ${handle}`);
}

if (process.argv[1]?.endsWith("photos.ts")) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
