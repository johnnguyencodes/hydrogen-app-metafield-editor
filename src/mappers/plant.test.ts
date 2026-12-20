import { describe, expect, it } from "vitest";
import { loadPlants } from "../content/plants";
import { canonicalHash } from "../sync/state";
import { remoteToCanonical, toCanonical, toInput } from "./plant";
import type { ProductNode } from "./plant";

const validRoot = "src/content/__fixtures__/plants-valid";
const lookup = (key: string) => "gid://x/" + key;

describe("plant mapper", () => {
  it("maps a plant", () => {
    const plant = loadPlants({ has: () => true }, validRoot)[0];
    const canonical = toCanonical(plant, lookup);
    expect(canonical.fields.status).toBe("ACTIVE");
    expect(JSON.parse(canonical.fields["plant.acquisition"])).toEqual({
      method: "Purchased from",
      pText: "",
      aText: "ShopCactism @ Etsy",
      aHref: "https://www.etsy.com/shop/ShopCactism",
      date: "2024-10-13",
    });
    expect(JSON.parse(canonical.fields["plant.journal_entries"])).toEqual(
      plant.journal.map((e) => `gid://x/plant_journal_entry:${e.handle}`),
    );
    expect(JSON.parse(canonical.fields["plant.carousel"])).toEqual([
      "gid://x/photo:photo-2025-08-24-000",
    ]);
    expect(canonical.fields).not.toHaveProperty("seo.meta-description");
    const withSeo = toCanonical({ ...plant, seo_description: "d" }, lookup);
    expect(withSeo.fields["seo.meta-description"]).toBe("d");
  });

  it("builds the product update input", () => {
    const plant = loadPlants({ has: () => true }, validRoot)[0];
    const canonical = toCanonical(plant, lookup);
    const input = toInput(canonical, "gid://shopify/Product/1");
    expect(Object.keys(input.product).sort()).toEqual([
      "descriptionHtml",
      "id",
      "metafields",
      "status",
      "title",
    ]);
    for (const key of ["tags", "collections", "variants", "productType", "handle", "seo"]) {
      expect(input.product).not.toHaveProperty(key);
    }
    expect(input.product.metafields).toContainEqual({
      namespace: "plant",
      key: "acquisition",
      type: "json",
      value: canonical.fields["plant.acquisition"],
    });
  });

  it("reads keys returned as namespace.key by the keys filter", () => {
    const node: ProductNode = {
      handle: "a",
      title: "A",
      descriptionHtml: "",
      status: "ACTIVE",
      metafields: {
        nodes: [{ namespace: "plant", key: "plant.watering-frequency", value: "weekly" }],
      },
    };
    expect(remoteToCanonical(node).fields["plant.watering-frequency"]).toBe("weekly");
  });

  it("hashes the same as the local canonical for a remote node", () => {
    const plant = loadPlants({ has: () => true }, validRoot)[0];
    const canonical = toCanonical(plant, lookup);
    const metafields = Object.entries(canonical.fields)
      .filter(([key]) => key.includes("."))
      .map(([key, value]) => {
        const dot = key.indexOf(".");
        const isJson = value.startsWith("{") || value.startsWith("[");
        return {
          namespace: key.slice(0, dot),
          key: key.slice(dot + 1),
          value: isJson ? JSON.stringify(JSON.parse(value), null, 2) : value,
        };
      });
    const node = {
      handle: canonical.handle,
      title: canonical.fields.title,
      descriptionHtml: canonical.fields.descriptionHtml + "\n",
      status: canonical.fields.status,
      metafields: {
        nodes: [
          ...metafields,
          { namespace: "plant", key: "images", value: "[]" },
          { namespace: "seo", key: "other", value: '"x"' },
        ],
      },
      tags: ["unmanaged"],
      productType: "unmanaged",
      variants: [],
      collections: [],
    } as ProductNode;
    const remote = remoteToCanonical(node);
    expect(canonicalHash(remote)).toBe(canonicalHash(canonical));
    expect(remote.fields).not.toHaveProperty("plant.images");
    expect(remote.fields).not.toHaveProperty("seo.other");
  });

  it("throws naming the handle when a photo has no GID", () => {
    const plant = loadPlants({ has: () => true }, validRoot)[0];
    const noPhotos = (key: string) =>
      key.startsWith("photo:") ? undefined : lookup(key);
    expect(() => toCanonical(plant, noPhotos)).toThrow(/photo-2025-08-24-000/);
  });

  it("throws naming the handle when a journal entry has no GID", () => {
    const plant = loadPlants({ has: () => true }, validRoot)[0];
    const noJournal = (key: string) =>
      key.startsWith("plant_journal_entry:") ? undefined : lookup(key);
    expect(() => toCanonical(plant, noJournal)).toThrow(
      plant.journal[0].handle,
    );
  });

  it("throws on an unknown status", () => {
    const plant = loadPlants({ has: () => true }, validRoot)[0];
    expect(() => toCanonical({ ...plant, status: "gone" }, lookup)).toThrow(
      /euphorbia-obesa/,
    );
  });
});