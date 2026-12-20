import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { stringify } from "yaml";
import type { Gear } from "../../src/content/gear";

export type GearFile = Pick<
  Gear,
  "handle" | "type" | "display_name" | "date" | "summary" | "main_photo"
>;

export function renderGearFile(gear: GearFile): { file: string; text: string } {
  const obj: Record<string, unknown> = {
    handle: gear.handle,
    type: gear.type,
    display_name: gear.display_name,
    date: gear.date,
  };
  const optional: Record<string, string | undefined> = {
    summary: gear.summary,
    main_photo: gear.main_photo,
  };
  for (const [key, value] of Object.entries(optional)) {
    if (value !== undefined) obj[key] = value;
  }
  const text = `---\n${stringify(obj, { lineWidth: 0 })}---\n`;
  const file = `gear/${gear.handle}.md`;
  return { file, text };
}

export function writeGearFiles(
  root: string,
  gear: GearFile[],
): { written: number; unchanged: number } {
  let written = 0;
  let unchanged = 0;
  for (const entry of gear) {
    const { file, text } = renderGearFile(entry);
    const full = path.join(root, file);
    mkdirSync(path.dirname(full), { recursive: true });
    if (existsSync(full) && readFileSync(full, "utf8") === text) {
      unchanged += 1;
    } else {
      writeFileSync(full, text);
      written += 1;
    }
  }
  return { written, unchanged };
}