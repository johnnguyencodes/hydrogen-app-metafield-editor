import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadPlants } from "../../src/content/plants";
import { renderPlantFiles, writePlantFiles } from "./plantFiles";
import type { PlantOut } from "./plantsBuild";

const roots: string[] = [];
afterEach(() => {
  while (roots.length > 0) rmSync(roots.pop()!, { recursive: true, force: true });
});

const plant: PlantOut = {
  handle: "p",
  body: "<p>Hello <i>there</i></p>\n<p>Two</p>",
  frontmatter: { handle: "p", title: "P: the plant", status: "active", carousel: ["photo-2025-01-01-001"] },
  journal: [
    { date: "2025-02-01", frontmatter: { date: "2025-02-01", title: "2025-02-01", photos: ["photo-2025-01-01-001"] }, body: "" },
    { date: "2025-01-01", frontmatter: { date: "2025-01-01", title: "First" }, body: "<p>x</p>\n" },
  ],
};

describe("plant files", () => {
  it("renders index and journal files with one trailing newline", () => {
    const files = renderPlantFiles(plant);
    expect(files.map((f) => f.file)).toEqual([
      "plants/p/index.md",
      "plants/p/journal/2025-02-01.md",
      "plants/p/journal/2025-01-01.md",
    ]);
    expect(files[0].text.endsWith("<p>Two</p>\n")).toBe(true);
    expect(files[1].text.endsWith("---\n")).toBe(true);
    expect(files[2].text.endsWith("<p>x</p>\n")).toBe(true);
  });

  it("writes files that the plant parser accepts, and a rerun changes nothing", () => {
    const root = mkdtempSync(path.join(tmpdir(), "plantFiles-"));
    roots.push(root);
    expect(writePlantFiles(root, [plant])).toEqual({ written: 3, unchanged: 0 });
    expect(writePlantFiles(root, [plant])).toEqual({ written: 0, unchanged: 3 });
    const loaded = loadPlants({ has: () => true }, root);
    expect(loaded).toHaveLength(1);
    expect(loaded[0].title).toBe("P: the plant");
    expect(loaded[0].journal.map((j) => j.title)).toEqual(["2025-02-01", "First"]);
    expect(readFileSync(path.join(root, "plants/p/index.md"), "utf8")).toContain("P: the plant");
  });
});
