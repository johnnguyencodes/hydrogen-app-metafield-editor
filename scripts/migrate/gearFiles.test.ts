import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadGear } from "../../src/content/gear";
import { renderGearFile, writeGearFiles, type GearFile } from "./gearFiles";

const roots: string[] = [];

function makeRoot(): string {
  const root = mkdtempSync(path.join(tmpdir(), "gearFiles-"));
  roots.push(root);
  return root;
}

afterEach(() => {
  while (roots.length > 0) {
    const root = roots.pop();
    if (root !== undefined) rmSync(root, { recursive: true, force: true });
  }
});

const camera: GearFile = {
  handle: "hasselblad-500c",
  type: "camerabody",
  display_name: "Hasselblad 500C",
  date: "2024-01-15",
  summary: "A classic medium format body",
  main_photo: "photo-x",
};

const film: GearFile = {
  handle: "portra-400",
  type: "filmstock",
  display_name: "Portra 400",
  date: "2025-08-22",
};

describe("renderGearFile", () => {
  it("renders the exact text for gear with optional fields", () => {
    const { file, text } = renderGearFile(camera);
    expect(file).toBe("gear/hasselblad-500c.md");
    expect(text).toBe(
      `---\n` +
        `handle: hasselblad-500c\n` +
        `type: camerabody\n` +
        `display_name: Hasselblad 500C\n` +
        `date: 2024-01-15\n` +
        `summary: A classic medium format body\n` +
        `main_photo: photo-x\n` +
        `---\n`,
    );
  });

  it("omits undefined optional fields and keeps key order", () => {
    const { file, text } = renderGearFile(film);
    expect(file).toBe("gear/portra-400.md");
    expect(text).toBe(
      `---\n` +
        `handle: portra-400\n` +
        `type: filmstock\n` +
        `display_name: Portra 400\n` +
        `date: 2025-08-22\n` +
        `---\n`,
    );
  });
});

describe("writeGearFiles", () => {
  it("writes once, then reports everything unchanged", () => {
    const root = makeRoot();
    expect(writeGearFiles(root, [camera, film])).toEqual({
      written: 2,
      unchanged: 0,
    });
    expect(writeGearFiles(root, [camera, film])).toEqual({
      written: 0,
      unchanged: 2,
    });
  });

  it("round trips through loadGear", () => {
    const root = makeRoot();
    writeGearFiles(root, [camera, film]);
    const gear = loadGear(new Set(["photo-x"]), root + "/");
    expect(gear).toEqual([
      { ...camera, body: "", bodyHtml: "" },
      { ...film, body: "", bodyHtml: "" },
    ]);
  });
});