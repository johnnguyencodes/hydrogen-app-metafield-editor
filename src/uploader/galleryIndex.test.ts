import { describe, expect, it } from "vitest";
import { buildGalleryIndex } from "./galleryIndex";
import type { GalleryInput } from "./galleryTypes";

const photo = (handle: string, overrides: Record<string, unknown> = {}) => ({
  handle,
  kind: "photography" as const,
  date: "2025-01-01",
  source: "src",
  alt: `alt-${handle}`,
  ...overrides,
});

const input = (overrides: Partial<GalleryInput> = {}): GalleryInput => ({
  photos: [],
  files: {},
  gear: [],
  plants: [],
  posts: [],
  ...overrides,
});

describe("buildGalleryIndex", () => {
  it("returns one photo per input photo, sorted by handle ascending", () => {
    const result = buildGalleryIndex(
      input({ photos: [photo("c"), photo("a"), photo("b")] }),
    );
    expect(result.map((p) => p.handle)).toEqual(["a", "b", "c"]);
  });

  it("copies file path when present, empty string when missing", () => {
    const result = buildGalleryIndex(
      input({ photos: [photo("p1")], files: { p1: "content/photos/p1.md" } }),
    );
    expect(result[0].file).toBe("content/photos/p1.md");
    expect(result[0].handle).toBe("p1");
    expect(result[0].date).toBe("2025-01-01");
    expect(result[0].alt).toBe("alt-p1");
    expect(result[0].source).toBe("src");
    expect(result[0].kind).toBe("photography");

    const missing = buildGalleryIndex(input({ photos: [photo("p2")] }));
    expect(missing[0].file).toBe("");
  });

  it("adds gear main_photo to the gear list and usage", () => {
    const result = buildGalleryIndex(
      input({
        photos: [photo("p1")],
        gear: [
          { handle: "g1", main_photo: "p1" },
          { handle: "g2" },
          { handle: "g3", main_photo: "other" },
        ],
      }),
    );
    expect(result[0].gear).toEqual(["g1"]);
    expect(result[0].usage).toEqual([{ type: "gear", ref: "g1" }]);
  });

  it("lists camera/lens/film/format in gear, deduped against gear items", () => {
    const result = buildGalleryIndex(
      input({
        photos: [
          photo("p1", {
            camera: "cam-1",
            lens: "lens-1",
            film: "film-1",
            format: "35mm",
          }),
        ],
        gear: [{ handle: "cam-1", main_photo: "p1" }],
      }),
    );
    expect(result[0].gear).toEqual(["cam-1", "lens-1", "film-1", "35mm"]);
    expect(result[0].usage).toEqual([{ type: "gear", ref: "cam-1" }]);
  });

  it("collects plants from the photo's plant, journals and carousels", () => {
    const result = buildGalleryIndex(
      input({
        photos: [photo("p1", { plant: "own-plant" })],
        plants: [
          {
            handle: "plant-a",
            carousel: ["p1"],
            journal: [{ photos: ["p1", "p2"] }, { photos: ["p1"] }],
          },
          { handle: "plant-b", carousel: [], journal: [] },
          { handle: "plant-c", carousel: ["p2"], journal: [] },
        ],
      }),
    );
    expect(result[0].plants).toEqual(["own-plant", "plant-a"]);
    expect(result[0].usage).toEqual([
      { type: "plant-journal", ref: "plant-a" },
      { type: "plant-carousel", ref: "plant-a" },
    ]);
  });

  it("maps post sections to blog and photo-journal usage", () => {
    const result = buildGalleryIndex(
      input({
        photos: [photo("p1"), photo("p2")],
        posts: [
          { handle: "post-1", section: "plants", photos: ["p1"] },
          { handle: "post-2", section: "photography", photos: ["p2"] },
          { handle: "post-3", section: "plants", photos: ["elsewhere"] },
        ],
      }),
    );
    expect(result[0].usage).toEqual([{ type: "blog", ref: "post-1" }]);
    expect(result[1].usage).toEqual([{ type: "photo-journal", ref: "post-2" }]);
  });

  it("gives an unused photo empty usage", () => {
    const result = buildGalleryIndex(
      input({
        photos: [photo("p1"), photo("p2", { camera: "cam", lens: "lens" })],
        posts: [{ handle: "post-1", section: "photography", photos: ["p1"] }],
      }),
    );
    expect(result[1].usage).toEqual([]);
    expect(result[1].gear).toEqual(["cam", "lens"]);
  });

  it("exposes which slot each frontmatter link fills", () => {
    const [photo] = buildGalleryIndex({
      photos: [
        { handle: "photo-2025-01-01-001", kind: "photography", date: "2025-01-01", source: "s", alt: "",
          camera: "f2", lens: "l", film: "g", format: "full" },
      ],
      files: {}, gear: [], plants: [], posts: [],
    });
    expect(photo.fields).toEqual({ camera: "f2", lens: "l", film: "g", format: "full" });
  });
});
