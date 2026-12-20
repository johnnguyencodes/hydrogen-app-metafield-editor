import { describe, expect, it } from "vitest";
import type { PhotoRef, SeoEntry, ShopifyGear } from "./gearBuild";
import { buildGear } from "./gearBuild";

function seo(
  type: SeoEntry["type"],
  handle: string,
  overrides: Partial<SeoEntry> = {},
): SeoEntry {
  return {
    type,
    handle,
    title: "Photography - Some Title",
    description: "A summary",
    updatedAt: "2024-01-02T00:00:00Z",
    ...overrides,
  };
}

function shopify(
  type: ShopifyGear["type"],
  handle: string,
  overrides: Partial<ShopifyGear> = {},
): ShopifyGear {
  return {
    type,
    handle,
    displayName: "Shopify Name",
    updatedAt: "2024-02-03T00:00:00Z",
    ...overrides,
  };
}

function photo(overrides: Partial<PhotoRef> = {}): PhotoRef {
  return {
    handle: "photo-2024-01-01-001",
    date: "2024-01-01",
    source: "https://cdn.example/photo.jpg",
    ...overrides,
  };
}

describe("buildGear union", () => {
  it("includes a photo-only handle with a problem", () => {
    const { gear, report, problems } = buildGear(
      [],
      [],
      [photo({ camera: "mystery-body" })],
    );

    expect(gear).toHaveLength(1);
    expect(gear[0]).toMatchObject({
      type: "camerabody",
      handle: "mystery-body",
      display_name: "mystery-body",
    });
    expect(report[0]).toMatchObject({
      type: "camerabody",
      handle: "mystery-body",
      inPlan: false,
      inShopify: false,
      photoCount: 1,
    });
    expect(problems).toContain(
      "camerabody:mystery-body: referenced by photos but not in seo or shopify",
    );
  });
});

describe("buildGear display name", () => {
  it("prefers the shopify displayName over the seo title", () => {
    const { gear } = buildGear(
      [seo("camerabody", "nikon-f2", { title: "Photography - Nikon F2" })],
      [shopify("camerabody", "nikon-f2", { displayName: "Nikon F2" })],
      [],
    );

    expect(gear[0].display_name).toBe("Nikon F2");
  });

  it("strips the leading Photography prefix from the seo title", () => {
    const { gear } = buildGear(
      [seo("camerabody", "nikon-f2", { title: "Phoography - Nikon F2" })],
      [],
      [],
    );

    expect(gear[0].display_name).toBe("Nikon F2");
  });
});

describe("buildGear date precedence", () => {
  it("ignores the shopify updatedAt and uses the newest photo date", () => {
    const { gear, report } = buildGear(
      [seo("camerabody", "b", { updatedAt: "2020-01-01T00:00:00Z" })],
      [shopify("camerabody", "b", { updatedAt: "2024-03-04T00:00:00Z" })],
      [photo({ camera: "b", date: "2021-05-06" })],
    );

    expect(gear[0].date).toBe("2021-05-06");
    expect(report[0].dateSource).toBe("photo");
  });

  it("uses the newest photo date over the seo date", () => {
    const { gear, report } = buildGear(
      [seo("camerabody", "b", { updatedAt: "2020-01-01T00:00:00Z" })],
      [],
      [
        photo({ camera: "b", date: "2021-05-06" }),
        photo({ camera: "b", date: "2022-07-08" }),
      ],
    );

    expect(gear[0].date).toBe("2022-07-08");
    expect(report[0].dateSource).toBe("photo");
  });

  it("falls back to the seo date when no photo references it", () => {
    const { gear, report } = buildGear(
      [seo("camerabody", "b", { updatedAt: "2020-01-01T00:00:00Z" })],
      [],
      [],
    );

    expect(gear[0].date).toBe("2020-01-01");
    expect(report[0].dateSource).toBe("seo");
  });
});

describe("buildGear main_photo", () => {
  it("matches a photo source ignoring the query string", () => {
    const { gear } = buildGear(
      [
        seo("camerabody", "b", {
          mediaUrl: "https://cdn.example/photo.jpg?v=123",
        }),
      ],
      [],
      [
        photo({
          camera: "b",
          source: "https://cdn.example/photo.jpg?v=999",
        }),
      ],
    );

    expect(gear[0].main_photo).toBe("photo-2024-01-01-001");
  });

  it("leaves main_photo undefined when no photo matches", () => {
    const { gear } = buildGear(
      [
        seo("camerabody", "b", {
          mediaUrl: "https://cdn.example/photo.jpg",
        }),
      ],
      [],
      [photo({ camera: "b", source: "https://cdn.example/other.jpg" })],
    );

    expect(gear[0].main_photo).toBeUndefined();
  });
});

describe("buildGear summary", () => {
  it("uses the seo description as summary when the entry is in seo", () => {
    const { gear } = buildGear(
      [seo("camerabody", "b", { description: "From seo" })],
      [],
      [],
    );

    expect(gear[0].summary).toBe("From seo");
  });

  it("leaves summary undefined when the entry is not in seo", () => {
    const { gear } = buildGear([], [shopify("camerabody", "b")], []);

    expect(gear[0].summary).toBeUndefined();
  });
});

describe("buildGear ordering", () => {
  it("sorts by GEAR_TYPES order then handle", () => {
    const { gear, report } = buildGear(
      [
        seo("filmformat", "z-format"),
        seo("camerabody", "b-body"),
        seo("filmstock", "a-stock"),
        seo("lens", "m-lens"),
      ],
      [],
      [],
    );

    expect(gear.map((entry) => [entry.type, entry.handle])).toEqual([
      ["camerabody", "b-body"],
      ["lens", "m-lens"],
      ["filmstock", "a-stock"],
      ["filmformat", "z-format"],
    ]);
    expect(report.map((row) => [row.type, row.handle])).toEqual(
      gear.map((entry) => [entry.type, entry.handle]),
    );
  });
});