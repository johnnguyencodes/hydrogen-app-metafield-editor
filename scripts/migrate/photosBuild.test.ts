import { describe, expect, it } from "vitest";
import type { SourcePhotography, SourcePlant } from "./photosBuild";
import { buildPhotos } from "./photosBuild";

function photoSource(
  meta: Record<string, string | number | undefined>,
  overrides: Partial<SourcePhotography> = {},
): SourcePhotography {
  return {
    alt: "alt text",
    image: { url: "https://cdn.example/photo.jpg" },
    meta,
    ...overrides,
  };
}

function plantSource(
  handle: string,
  value: unknown,
  extraMetafields: SourcePlant["metafields"] = [],
): SourcePlant {
  return {
    handle,
    metafields: [
      { namespace: "plant", key: "images", value },
      ...extraMetafields,
    ],
  };
}

describe("buildPhotos photography", () => {
  it("maps photography fields and formats aperture/shutter/iso", () => {
    const result = buildPhotos(
      [
        photoSource({
          date: "2025-08-16",
          index: "001",
          cameraBody: "Canon R5",
          lens: "RF 50mm",
          filmStockBrand: "fujifilm",
          filmFormat: "120",
          aperture: "f56",
          shutterspeed: "1-640s",
          isoNumber: "400",
        }),
      ],
      [],
    );

    expect(result.photos).toEqual([
      {
        handle: "photo-2025-08-16-001",
        kind: "photography",
        date: "2025-08-16",
        source: "https://cdn.example/photo.jpg",
        alt: "alt text",
        camera: "Canon R5",
        lens: "RF 50mm",
        film: "fujifilm-400",
        format: "120",
        iso: "400",
        aperture: "f/5.6",
        shutter: "1/640",
      },
    ]);
    expect(result.problems).toEqual([]);
    expect(result.skipped).toEqual([]);
  });

  it("omits aperture/shutter/iso keys when values are unknown or invalid", () => {
    const result = buildPhotos(
      [
        photoSource({
          date: "2025-08-16",
          index: "001",
          cameraBody: "Canon R5",
          lens: "RF 50mm",
          filmStockBrand: "Portra 400",
          filmFormat: "120",
          aperture: "unknown",
          shutterspeed: "9-1000s",
          isoNumber: "0",
        }),
      ],
      [],
    );

    const photo = result.photos[0];
    expect(photo).not.toHaveProperty("aperture");
    expect(photo).not.toHaveProperty("shutter");
    expect(photo).not.toHaveProperty("iso");
  });

  it("carries iso-prefixed ISO for digital photos without touching the film handle", () => {
    const result = buildPhotos(
      [
        photoSource({
          date: "2025-10-25",
          index: "001",
          cameraBody: "nikon-d850",
          lens: "x",
          filmStockBrand: "45mp",
          filmFormat: "full-frame",
          isoNumber: "iso-64",
        }),
      ],
      [],
    );
    expect(result.photos[0].iso).toBe("64");
    expect(result.photos[0].film).toBe("45mp");
  });

  it("records missing gear problems but still includes the photo", () => {
    const result = buildPhotos(
      [
        photoSource({
          date: "2025-08-16",
          index: "001",
          cameraBody: "unknown",
          lens: "",
          filmStockBrand: undefined,
          filmFormat: "35mm",
        }),
      ],
      [],
    );

    expect(result.problems).toEqual([
      "photo-2025-08-16-001: missing cameraBody",
      "photo-2025-08-16-001: missing lens",
      "photo-2025-08-16-001: missing filmStockBrand",
    ]);
    expect(result.photos).toHaveLength(1);
    expect(result.photos[0]).not.toHaveProperty("camera");
    expect(result.photos[0]).not.toHaveProperty("lens");
    expect(result.photos[0]).not.toHaveProperty("film");
    expect(result.photos[0]).toHaveProperty("format", "35mm");
  });

  it("reports duplicate handles and keeps only the first", () => {
    const result = buildPhotos(
      [
        photoSource({ date: "2025-08-16", index: "001", cameraBody: "a", lens: "b", filmStockBrand: "c", filmFormat: "d" }, { image: { url: "https://cdn.example/first.jpg" } }),
        photoSource({ date: "2025-08-16", index: "001", cameraBody: "a", lens: "b", filmStockBrand: "c", filmFormat: "d" }, { image: { url: "https://cdn.example/second.jpg" } }),
      ],
      [],
    );

    expect(result.problems).toEqual(["photo-2025-08-16-001: duplicate handle"]);
    expect(result.photos).toHaveLength(1);
    expect(result.photos[0].source).toBe("https://cdn.example/first.jpg");
  });

  it("sorts photography by date then index string-compare", () => {
    const result = buildPhotos(
      [
        photoSource({ date: "2025-08-16", index: "010" }),
        photoSource({ date: "2025-08-16", index: "002" }),
        photoSource({ date: "2025-08-15", index: "001" }),
      ],
      [],
    );

    expect(result.photos.map((p) => p.handle)).toEqual([
      "photo-2025-08-15-001",
      "photo-2025-08-16-002",
      "photo-2025-08-16-010",
    ]);
  });
});

describe("buildPhotos plants", () => {
  it("allocates -001 and -002 for two plants sharing a date", () => {
    const result = buildPhotos(
      [],
      [
        plantSource("zzz-plant", [{ image: { url: "https://cdn.example/z.jpg" }, meta: { category: "carousel", date: "2025-08-16" } }]),
        plantSource("aaa-plant", [{ image: { url: "https://cdn.example/a.jpg" }, meta: { category: "carousel", date: "2025-08-16" } }]),
      ],
    );

    expect(result.photos.map((p) => p.handle)).toEqual([
      "photo-2025-08-16-001",
      "photo-2025-08-16-002",
    ]);
    expect(result.photos.map((p) => p.plant)).toEqual(["aaa-plant", "zzz-plant"]);
    expect(result.map).toEqual([
      { handle: "photo-2025-08-16-001", plant: "aaa-plant", role: "carousel", index: 0, url: "https://cdn.example/a.jpg" },
      { handle: "photo-2025-08-16-002", plant: "zzz-plant", role: "carousel", index: 0, url: "https://cdn.example/z.jpg" },
    ]);
  });

  it("a photography handle for the same date bumps the first plant to -002", () => {
    const result = buildPhotos(
      [photoSource({ date: "2025-08-16", index: "001" })],
      [
        plantSource("monstera", [
          { image: { url: "https://cdn.example/m.jpg" }, meta: { category: "journal", date: "2025-08-16" } },
        ]),
      ],
    );

    expect(result.photos.map((p) => p.handle)).toEqual([
      "photo-2025-08-16-001",
      "photo-2025-08-16-002",
    ]);
    expect(result.photos[1]).toEqual({
      handle: "photo-2025-08-16-002",
      kind: "plant",
      date: "2025-08-16",
      source: "https://cdn.example/m.jpg",
      alt: "",
      plant: "monstera",
    });
  });

  it("puts photography photos before plant photos in creation order", () => {
    const result = buildPhotos(
      [photoSource({ date: "2025-08-16", index: "001" })],
      [plantSource("fern", [{ image: { url: "https://cdn.example/f.jpg" }, meta: { category: "carousel", date: "2025-08-16" } }])],
    );

    expect(result.photos.map((p) => p.kind)).toEqual(["photography", "plant"]);
  });

  it("maps carousel and journal entries with array index", () => {
    const result = buildPhotos(
      [],
      [
        plantSource("rose", [
          { image: { url: "https://cdn.example/0.jpg" }, meta: { category: "carousel", date: "2025-08-16" } },
          { image: { url: "https://cdn.example/1.jpg" }, meta: { category: "journal", date: "2025-08-16" } },
          { image: { url: "https://cdn.example/2.jpg" }, meta: { category: "carousel", date: "2025-08-16" } },
        ]),
      ],
    );

    expect(result.map).toEqual([
      { handle: "photo-2025-08-16-001", plant: "rose", role: "carousel", index: 0, url: "https://cdn.example/0.jpg" },
      { handle: "photo-2025-08-16-002", plant: "rose", role: "journal", index: 1, url: "https://cdn.example/1.jpg" },
      { handle: "photo-2025-08-16-003", plant: "rose", role: "carousel", index: 2, url: "https://cdn.example/2.jpg" },
    ]);
  });

  it("skips video entries and unknown categories", () => {
    const result = buildPhotos(
      [],
      [
        plantSource("cactus", [
          { meta: { category: "carousel", date: "2025-08-16" } },
          { image: { url: "https://cdn.example/1.jpg" }, meta: { category: "model", date: "2025-08-16" } },
          { image: { url: "https://cdn.example/2.jpg" }, meta: { category: "carousel", date: "2025-08-16" } },
        ]),
      ],
    );

    expect(result.skipped).toEqual([
      "cactus#0: not an image",
      "cactus#1: category model",
    ]);
    expect(result.photos).toHaveLength(1);
    expect(result.map).toHaveLength(1);
  });

  it("skips plants without an images metafield", () => {
    const result = buildPhotos([], [
      { handle: "empty", metafields: [{ namespace: "plant", key: "other", value: "x" }] },
      plantSource("null-images", null),
    ]);

    expect(result.photos).toEqual([]);
    expect(result.map).toEqual([]);
    expect(result.problems).toEqual([]);
    expect(result.skipped).toEqual([]);
  });
});

describe("buildPhotos purity", () => {
  it("gives deep-equal output for shuffled input", () => {
    const photography: SourcePhotography[] = [
      photoSource({ date: "2025-08-16", index: "002", cameraBody: "a", lens: "b", filmStockBrand: "c", filmFormat: "d", aperture: "f28", shutterspeed: "1-125s", isoNumber: "200" }, { image: { url: "https://cdn.example/2.jpg" } }),
      photoSource({ date: "2025-08-15", index: "001", cameraBody: "a", lens: "b", filmStockBrand: "c", filmFormat: "d" }, { image: { url: "https://cdn.example/1.jpg" } }),
      photoSource({ date: "2025-08-16", index: "001", cameraBody: "a", lens: "b", filmStockBrand: "c", filmFormat: "d" }, { image: { url: "https://cdn.example/3.jpg" } }),
    ];
    const plants: SourcePlant[] = [
      plantSource("zzz", [
        { image: { url: "https://cdn.example/z0.jpg" }, meta: { category: "carousel", date: "2025-08-16" } },
        { image: { url: "https://cdn.example/z1.jpg" }, meta: { category: "journal", date: "2025-08-17" } },
      ]),
      plantSource("aaa", [
        { image: { url: "https://cdn.example/a0.jpg" }, meta: { category: "carousel", date: "2025-08-16" } },
      ]),
    ];

    const shuffledPhotography = [photography[2], photography[0], photography[1]];
    const shuffledPlants = [plants[1], plants[0]];

    expect(buildPhotos(shuffledPhotography, shuffledPlants)).toEqual(
      buildPhotos(photography, plants),
    );
    expect(buildPhotos(photography, plants)).toEqual(
      buildPhotos(photography, plants),
    );
  });

  it("does not mutate its inputs", () => {
    const photography: SourcePhotography[] = [
      photoSource({ date: "2025-08-16", index: "001" }),
      photoSource({ date: "2025-08-15", index: "001" }),
    ];
    const plants: SourcePlant[] = [
      plantSource("b", [{ image: { url: "https://cdn.example/b.jpg" }, meta: { category: "carousel", date: "2025-08-16" } }]),
      plantSource("a", [{ image: { url: "https://cdn.example/a.jpg" }, meta: { category: "carousel", date: "2025-08-16" } }]),
    ];

    buildPhotos(photography, plants);

    expect(photography.map((p) => p.meta.index)).toEqual(["001", "001"]);
    expect(photography[0].meta.date).toBe("2025-08-16");
    expect(plants.map((p) => p.handle)).toEqual(["b", "a"]);
  });

  it("appends the iso to the film handle once", () => {
    const base = { date: "2025-08-16", index: "001", cameraBody: "a", lens: "b", filmFormat: "d" };
    const src = (film: string, iso?: string) =>
      photoSource({ ...base, filmStockBrand: film, ...(iso ? { isoNumber: iso } : {}) }, { image: { url: "https://cdn.example/1.jpg" } });
    expect(buildPhotos([src("kodak-gold", "200")], []).photos[0].film).toBe("kodak-gold-200");
    expect(buildPhotos([src("kodak-gold-200", "200")], []).photos[0].film).toBe("kodak-gold-200");
    expect(buildPhotos([src("45mp")], []).photos[0].film).toBe("45mp");
  });
});