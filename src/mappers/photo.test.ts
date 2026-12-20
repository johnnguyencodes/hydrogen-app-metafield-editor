import { describe, expect, it } from "vitest";
import { loadPhotos } from "../content/photos";
import { canonicalHash } from "../sync/state";
import {
  FRAGMENT,
  MANAGED,
  remoteToCanonical,
  toCanonical,
  toInput,
} from "./photo";
import type { MetaobjectNode } from "./shared";

const validRoot = "src/content/__fixtures__/photos-valid";

const gids: Record<string, string> = {
  "camerabody:nikon-d850": "gid://shopify/Metaobject/1",
  "lens:nikkor-35mm-105mm-f35-f45-ais": "gid://shopify/Metaobject/2",
  "filmstock:45mp": "gid://shopify/Metaobject/3",
  "filmformat:full-frame": "gid://shopify/Metaobject/4",
  "product:maidenhair-fern": "gid://shopify/Product/5",
};
const lookup = (key: string) => gids[key];

function entries(fields: Record<string, string>) {
  return Object.entries(fields).map(([key, value]) => ({ key, value }));
}

describe("photo mapper", () => {
  it("maps a photography photo", () => {
    const photos = loadPhotos(validRoot);
    expect(toCanonical(photos[0], lookup)).toEqual({
      type: "photo",
      handle: "photo-2024-01-15-001",
      fields: {
        kind: "photography",
        date: "2024-01-15",
        sort_key: "2024-01-15-001",
        index: "001",
        alt: "Frost on bare branches",
        camera_body: "gid://shopify/Metaobject/1",
        lens: "gid://shopify/Metaobject/2",
        film_stock: "gid://shopify/Metaobject/3",
        film_format: "gid://shopify/Metaobject/4",
        iso: "200",
        aperture: "f/11",
        shutterspeed: "1/250",
      },
    });
  });

  it("maps a plant photo to its plant GID and no gear fields", () => {
    const photos = loadPhotos(validRoot);
    const canonical = toCanonical(photos[2], lookup);
    expect(canonical.fields).toEqual({
      kind: "plant",
      date: "2025-08-23",
      alt: "A fern unfurling",
      sort_key: "2025-08-23-001",
      index: "001",
      plant: "gid://shopify/Product/5",
    });
    expect(canonical.fields).not.toHaveProperty("image");
  });

  it("builds the metaobject input shape", () => {
    const photos = loadPhotos(validRoot);
    const input = toInput(toCanonical(photos[2], lookup));
    expect(input.handle).toEqual({
      type: "photo",
      handle: "photo-2025-08-23-001",
    });
    expect(input.metaobject.fields).toEqual([
      { key: "kind", value: "plant" },
      { key: "date", value: "2025-08-23" },
      { key: "alt", value: "A fern unfurling" },
      { key: "sort_key", value: "2025-08-23-001" },
      { key: "index", value: "001" },
      { key: "plant", value: "gid://shopify/Product/5" },
    ]);
  });

  it("hashes the same as the local canonical for a remote node", () => {
    const photos = loadPhotos(validRoot);
    const canonical = toCanonical(photos[0], lookup);
    const node: MetaobjectNode = {
      handle: "photo-2024-01-15-001",
      type: "photo",
      fields: [
        ...entries(canonical.fields),
        { key: "image_url", value: "https://cdn.example/dsc_0100.webp" },
        { key: "image_width", value: "2000" },
        { key: "image_height", value: "1333" },
        { key: "file_type", value: "IMAGE" },
        { key: "image", value: null },
        { key: "plant", value: null },
      ],
    };
    const remote = remoteToCanonical(node);
    expect(canonicalHash(remote)).toBe(canonicalHash(canonical));
    expect(remote.fields).not.toHaveProperty("image_url");
    expect(remote.fields).not.toHaveProperty("image_width");
    expect(remote.fields).not.toHaveProperty("image_height");
    expect(remote.fields).not.toHaveProperty("file_type");
    expect(remote.fields).not.toHaveProperty("image");
  });

  it("throws naming the handle when a reference is missing", () => {
    const photos = loadPhotos(validRoot);
    expect(() => toCanonical(photos[0], () => undefined)).toThrow(
      /photo-2024-01-15-001/,
    );
  });

  it("names the real gear type when a reference is mistyped", () => {
    const photo = {
      handle: "photo-2025-01-01-001",
      kind: "photography" as const,
      date: "2025-01-01",
      source: "media/ready/x.webp",
      alt: "x",
      format: "nikon-f6",
    };
    const bodyOnly: Record<string, string> = {
      "camerabody:nikon-f6": "gid://shopify/Metaobject/9",
    };
    expect(() => toCanonical(photo, (key) => bodyOnly[key])).toThrow(
      "format: nikon-f6 is a camerabody, not a filmformat",
    );
  });

  it("exports the fragment and the managed keys", () => {
    expect(FRAGMENT).toContain("fragment PhotoMapperFields on Metaobject");
    expect(MANAGED).not.toContain("image_url");
    expect(MANAGED).not.toContain("image_width");
    expect(MANAGED).not.toContain("image_height");
    expect(MANAGED).not.toContain("file_type");
  });
});