// P4 PR 2: turns product-data/plants/*.json into content/plants/<handle>/index.md
// and content/plants/<handle>/journal/<date>.md. Needs content/photos and
// scripts/migrate/out/photo-map.json from the photos migration.
//
// Run: npx tsx scripts/migrate/plants.ts
// No network, no Shopify. Safe to re-run: same output.
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { writePlantFiles } from "./plantFiles";
import type { MapEntry } from "./photosBuild";
import { buildPlants, type SourcePlantFull } from "./plantsBuild";

const CONTENT_ROOT = "content";
const SOURCE_DIR = "product-data/plants";
const MAP_PATH = "scripts/migrate/out/photo-map.json";

function main(): void {
  const plants = readdirSync(SOURCE_DIR)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => JSON.parse(readFileSync(path.join(SOURCE_DIR, name), "utf8")) as SourcePlantFull);
  const map = (JSON.parse(readFileSync(MAP_PATH, "utf8")) as { entries: MapEntry[] }).entries;

  const result = buildPlants(plants, map);
  const journalCount = result.plants.reduce((n, p) => n + p.journal.length, 0);
  console.log(`plants: ${result.plants.length} (source files: ${plants.length})`);
  console.log(`journal entries: ${journalCount} (new entries for undated photos: ${result.addedJournal.length})`);
  for (const line of result.addedJournal) console.log(`ADDED journal entry ${line}`);
  for (const line of result.problems) console.log(`PROBLEM ${line}`);

  const written = writePlantFiles(CONTENT_ROOT, result.plants);
  console.log(`content files written ${written.written}, unchanged ${written.unchanged}`);
  if (result.problems.length > 0) process.exitCode = 1;
}

main();
