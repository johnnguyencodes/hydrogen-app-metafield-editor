import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Photo } from "../../src/content/photos";
import { loadPhotos } from "../../src/content/photos";
import { renderPhotoFile, writePhotoFiles } from "./photoFiles";

const roots: string[] = [];

function makeRoot(): string {
  const root = mkdtempSync(path.join(tmpdir(), "photoFiles-"));
  roots.push(root);
  return root;
}

afterEach(() => {
  while (roots.length > 0) {
    const root = roots.pop();
    if (root !== undefined) rmSync(root, { recursive: true, force: true });
  }
});

const photography: Photo = {
  handle: "photo-2024-01-15-001",
  kind: "photography",
  date: "2024-01-15",
  source: "/photos/ridge.jpg",
  alt: "Morning fog over the ridge",
  camera: "hasselblad-500c",
  lens: "80mm",
  film: "portra-400",
  format: "6x6",
  iso: "400",
  aperture: "f/8",
  shutter: "1/125",
};

const plant: Photo = {
  handle: "photo-2025-08-22-012",
  kind: "plant",
  date: "2025-08-22",
  source: "/photos/fern.jpg",
  alt: "",
  plant: "maidenhair-fern",
};

describe("renderPhotoFile", () => {
  it("renders the exact text for a photography photo", () => {
    const { file, text } = renderPhotoFile(photography);
    expect(file).toBe("photos/2024/photo-2024-01-15-001.md");
    expect(text).toBe(
      `---\n` +
        `handle: photo-2024-01-15-001\n` +
        `kind: photography\n` +
        `date: 2024-01-15\n` +
        `source: /photos/ridge.jpg\n` +
        `alt: Morning fog over the ridge\n` +
        `camera: hasselblad-500c\n` +
        `lens: 80mm\n` +
        `film: portra-400\n` +
        `format: 6x6\n` +
        `iso: "400"\n` +
        `aperture: f/8\n` +
        `shutter: 1/125\n` +
        `---\n`,
    );
  });

  it("renders the exact text for a plant photo, keeping alt \"\"", () => {
    const { file, text } = renderPhotoFile(plant);
    expect(file).toBe("photos/2025/photo-2025-08-22-012.md");
    expect(text).toBe(
      `---\n` +
        `handle: photo-2025-08-22-012\n` +
        `kind: plant\n` +
        `date: 2025-08-22\n` +
        `source: /photos/fern.jpg\n` +
        `alt: ""\n` +
        `plant: maidenhair-fern\n` +
        `---\n`,
    );
  });
});

describe("writePhotoFiles", () => {
  it("writes once, then reports everything unchanged", () => {
    const root = makeRoot();
    expect(writePhotoFiles(root, [photography, plant])).toEqual({
      written: 2,
      unchanged: 0,
    });
    expect(writePhotoFiles(root, [photography, plant])).toEqual({
      written: 0,
      unchanged: 2,
    });
  });

  it("round trips through loadPhotos", () => {
    const root = makeRoot();
    writePhotoFiles(root, [photography, plant]);
    const photos = loadPhotos(root);
    expect(photos).toEqual([photography, plant]);
    expect(photos[0].iso).toBe("400");
    expect(photos[1].alt).toBe("");
  });
});