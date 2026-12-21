import { describe, expect, it } from "vitest";
import {
  chunk,
  formatPlan,
  isEmptyPlan,
  planDeletions,
  type FetchedState,
} from "./oldFieldsPlan";

const photo = (handle: string, fields: Record<string, string | null>) => ({
  id: `gid://shopify/Metaobject/${handle}`,
  handle,
  fields: Object.entries(fields).map(([key, value]) => ({ key, value })),
});

const state = (): FetchedState => ({
  products: [
    { id: "p1", handle: "a", presentKeys: ["journal", "images", "acquisition"] },
    { id: "p2", handle: "b", presentKeys: ["acquisition"] },
    { id: "p3", handle: "c", presentKeys: ["images"] },
  ],
  photos: [
    photo("x", { image: "gid://f/1", image_url: "u", image_width: "10", image_height: "5", file_type: "IMAGE" }),
    photo("y", { image: "gid://f/2", image_url: "", image_width: null }),
  ],
  metafieldDefinitions: [
    { id: "d1", key: "images" },
    { id: "d2", key: "journal" },
    { id: "d3", key: "acquisition" },
  ],
  photoDefinition: {
    id: "pd",
    fieldKeys: ["image", "kind", "image_url", "image_width", "image_height", "file_type"],
  },
});

describe("planDeletions", () => {
  it("lists old metafields per product in product then key order", () => {
    const plan = planDeletions(state());
    expect(plan.metafieldDeletes.map((d) => `${d.handle}.${d.key}`)).toEqual([
      "a.images",
      "a.journal",
      "c.images",
    ]);
    expect(plan.metafieldDeletes[0]).toMatchObject({ ownerId: "p1", namespace: "plant" });
    expect(plan.metafieldDefinitionDeletes).toEqual([
      { id: "d1", key: "images" },
      { id: "d2", key: "journal" },
    ]);
  });

  it("removes the four photo fields and counts non-empty values", () => {
    const plan = planDeletions(state());
    expect(plan.photoDefinitionId).toBe("pd");
    expect(plan.photoFieldKeysToRemove).toEqual(["image_url", "image_width", "image_height", "file_type"]);
    expect(plan.photoValueCounts).toEqual({ image_url: 1, image_width: 1, image_height: 1, file_type: 1 });
  });

  it("finds photos without an image", () => {
    const s = state();
    s.photos.push(photo("z", { image: null }), photo("w", { image: "" }), photo("v", {}));
    expect(planDeletions(s).photosMissingImage).toEqual(["z", "w", "v"]);
  });

  it("is empty on a re-run", () => {
    const plan = planDeletions({
      products: [{ id: "p1", handle: "a", presentKeys: ["acquisition"] }],
      photos: [photo("x", { image: "gid://f/1" })],
      metafieldDefinitions: [{ id: "d3", key: "acquisition" }],
      photoDefinition: { id: "pd", fieldKeys: ["image", "kind"] },
    });
    expect(isEmptyPlan(plan)).toBe(true);
    expect(formatPlan(plan)).toEqual(["Nothing to delete: the old fields are already gone."]);
  });

  it("handles a missing photo definition", () => {
    const s = state();
    s.photoDefinition = null;
    const plan = planDeletions(s);
    expect(plan.photoDefinitionId).toBeNull();
    expect(plan.photoFieldKeysToRemove).toEqual([]);
  });
});

describe("chunk", () => {
  it("splits evenly and unevenly", () => {
    expect(chunk([1, 2, 3, 4], 2)).toEqual([[1, 2], [3, 4]]);
    expect(chunk([1, 2, 3], 2)).toEqual([[1, 2], [3]]);
    expect(chunk([], 2)).toEqual([]);
  });
  it("rejects size < 1", () => {
    expect(() => chunk([1], 0)).toThrow();
  });
});

describe("formatPlan", () => {
  it("truncates the handle sample", () => {
    const s = state();
    s.products = Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, handle: `h${i}`, presentKeys: ["images"] }));
    const lines = formatPlan(planDeletions(s), 3);
    expect(lines[0]).toBe("product metafield plant.images: 8 value(s) on 8 product(s), e.g. h0, h1, h2, ...");
    expect(lines.some((l) => l.includes("photo field file_type"))).toBe(true);
  });
});
