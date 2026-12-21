import { describe, expect, it } from "vitest";
import { filterGallery } from "./galleryFilter";
import type { GalleryPhoto } from "./galleryTypes";

const photo = (over: Partial<GalleryPhoto> = {}): GalleryPhoto => ({
  handle: "photo-2025-01-01-001",
  file: "content/photos/2025/photo-2025-01-01-001.md",
  date: "2025-01-01",
  alt: "",
  source: "",
  kind: "photography",
  fields: {},
  plants: [],
  gear: [],
  usage: [],
  ...over,
});

const photos: GalleryPhoto[] = [
  photo({
    handle: "sunset-ridge",
    date: "2025-01-01",
    plants: ["echinacea"],
    gear: ["canon-ae1", "50mm"],
    usage: [{ type: "gear", ref: "canon-ae1" }],
  }),
  photo({
    handle: "fern-detail",
    date: "2025-06-15",
    plants: ["maidenhair"],
    gear: ["pentax-k1000"],
    usage: [{ type: "plant-journal", ref: "fern" }],
  }),
  photo({ handle: "Fern-Morning", date: "2025-12-31", plants: ["maidenhair"] }),
];

describe("filterGallery", () => {
  it("returns all photos for an empty filter", () => {
    expect(filterGallery(photos, {})).toEqual(photos);
  });

  it("does not mutate the input array", () => {
    const input = [...photos];
    filterGallery(input, { q: "fern" });
    expect(input).toEqual(photos);
  });

  it("filters by a single usage type", () => {
    const result = filterGallery(photos, { usage: ["gear"] });
    expect(result.map((p) => p.handle)).toEqual(["sunset-ridge"]);
  });

  it("ORs several usage values, including 'unused'", () => {
    const result = filterGallery(photos, { usage: ["plant-journal", "unused"] });
    expect(result.map((p) => p.handle)).toEqual(["fern-detail", "Fern-Morning"]);
  });

  it("matches 'unused' only when usage is empty", () => {
    const result = filterGallery(photos, { usage: ["unused"] });
    expect(result.map((p) => p.handle)).toEqual(["Fern-Morning"]);
  });

  it("filters by plant", () => {
    const result = filterGallery(photos, { plant: "maidenhair" });
    expect(result.map((p) => p.handle)).toEqual(["fern-detail", "Fern-Morning"]);
  });

  it("filters by gear", () => {
    const result = filterGallery(photos, { gear: "50mm" });
    expect(result.map((p) => p.handle)).toEqual(["sunset-ridge"]);
  });

  it("treats date bounds as inclusive strings", () => {
    expect(filterGallery(photos, { from: "2025-01-01" })).toHaveLength(3);
    expect(filterGallery(photos, { from: "2025-01-02" })).toHaveLength(2);
    expect(filterGallery(photos, { to: "2025-12-31" })).toHaveLength(3);
    expect(filterGallery(photos, { to: "2025-06-14" })).toHaveLength(1);
    expect(
      filterGallery(photos, { from: "2025-01-01", to: "2025-06-15" }).map((p) => p.handle),
    ).toEqual(["sunset-ridge", "fern-detail"]);
  });

  it("matches q case-insensitively as a handle substring", () => {
    expect(filterGallery(photos, { q: "FERN" })).toHaveLength(2);
    expect(filterGallery(photos, { q: "fern-morning" })).toHaveLength(1);
  });

  it("ignores a q that is empty after trimming", () => {
    expect(filterGallery(photos, { q: "   " })).toHaveLength(3);
  });

  it("ANDs criteria together", () => {
    const result = filterGallery(photos, {
      usage: ["gear"],
      plant: "echinacea",
      gear: "50mm",
      from: "2025-01-01",
      to: "2025-01-01",
      q: "sunset",
    });
    expect(result.map((p) => p.handle)).toEqual(["sunset-ridge"]);
  });

  it("returns nothing when criteria cannot all match", () => {
    expect(filterGallery(photos, { plant: "echinacea", gear: "50mm", from: "2026-01-01" }))
      .toEqual([]);
  });

  it("preserves input order", () => {
    const result = filterGallery(photos, {});
    expect(result).toEqual(photos);
    expect(result.map((p) => p.handle)).toEqual(["sunset-ridge", "fern-detail", "Fern-Morning"]);
  });
});