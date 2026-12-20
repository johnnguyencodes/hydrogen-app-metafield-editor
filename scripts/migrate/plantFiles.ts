import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { stringify } from "yaml";
import type { PlantOut } from "./plantsBuild";

type Rendered = { file: string; text: string };

function render(frontmatter: Record<string, unknown>, body: string): string {
  const head = `---\n${stringify(frontmatter, { lineWidth: 0 })}---\n`;
  return body === "" ? head : `${head}${body.replace(/\n+$/, "")}\n`;
}

export function renderPlantFiles(plant: PlantOut): Rendered[] {
  const files: Rendered[] = [
    { file: `plants/${plant.handle}/index.md`, text: render(plant.frontmatter, plant.body) },
  ];
  for (const entry of plant.journal) {
    files.push({
      file: `plants/${plant.handle}/journal/${entry.date}.md`,
      text: render(entry.frontmatter, entry.body),
    });
  }
  return files;
}

export function writePlantFiles(
  root: string,
  plants: PlantOut[],
): { written: number; unchanged: number } {
  let written = 0;
  let unchanged = 0;
  for (const plant of plants) {
    for (const { file, text } of renderPlantFiles(plant)) {
      const full = path.join(root, file);
      mkdirSync(path.dirname(full), { recursive: true });
      if (existsSync(full) && readFileSync(full, "utf8") === text) {
        unchanged += 1;
      } else {
        writeFileSync(full, text);
        written += 1;
      }
    }
  }
  return { written, unchanged };
}
