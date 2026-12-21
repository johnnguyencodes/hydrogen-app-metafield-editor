import { describe, expect, it } from "vitest";
import { loadPosts } from "../content/posts";
import { canonicalHash } from "../sync/state";
import { FRAGMENT, remoteToCanonical, toCanonical, toInput } from "./post";
import type { MetaobjectNode } from "./shared";

const lookup = (key: string) => "gid://shopify/Metaobject/" + key;

const posts = loadPosts(
  { has: () => true },
  "src/content/__fixtures__/posts-valid",
);
const post = posts[0];
const canonical = toCanonical(post, lookup);

/** Pretty-prints a json field with every object's keys reversed. */
function messy(json: string): string {
  const flip = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(flip);
    if (value !== null && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value as Record<string, unknown>).reverse(),
      );
    }
    return value;
  };
  return JSON.stringify(flip(JSON.parse(json)), null, 2);
}

describe("post mapper", () => {
  it("maps the local post fields", () => {
    expect(canonical.type).toBe("post");
    expect(canonical.handle).toBe("hello-world");
    expect(canonical.fields.title).toBe("Hello World");
    expect(canonical.fields.section).toBe("photography");
    expect(canonical.fields.date).toBe("2025-11-13");
    expect(canonical.fields.excerpt).toBe("A test post");
    expect(canonical.fields.hero_photo).toBe(
      "gid://shopify/Metaobject/photo:photo-2025-11-13-001",
    );
    expect(canonical.fields.sort_key).toBe("2025-11-13 hello-world");
    expect(canonical.fields.seo_description).toBeUndefined();
  });

  it("maps draft to the metaobject status", () => {
    expect(canonical.status).toBe("ACTIVE");
    expect(toInput(canonical).metaobject.capabilities).toEqual({
      publishable: { status: "ACTIVE" },
    });
    const draft = toCanonical({ ...post, draft: true }, lookup);
    expect(draft.status).toBe("DRAFT");
    expect(toInput(draft).metaobject.capabilities).toEqual({
      publishable: { status: "DRAFT" },
    });
    expect(canonicalHash(draft)).not.toBe(canonicalHash(canonical));
  });

  it("reads the status back, so the remote hash follows a flip", () => {
    const node = (status: "ACTIVE" | "DRAFT"): MetaobjectNode => ({
      handle: "hello-world",
      type: "post",
      fields: Object.entries(canonical.fields).map(([key, value]) => ({
        key,
        value,
      })),
      capabilities: { publishable: { status } },
    });
    expect(remoteToCanonical(node("DRAFT")).status).toBe("DRAFT");
    expect(canonicalHash(remoteToCanonical(node("ACTIVE")))).toBe(
      canonicalHash(canonical),
    );
    expect(canonicalHash(remoteToCanonical(node("DRAFT")))).not.toBe(
      canonicalHash(canonical),
    );
    expect(FRAGMENT).toContain("capabilities { publishable { status } }");
  });

  it("keeps photo order in the photos list", () => {
    expect(JSON.parse(canonical.fields.photos)).toEqual([
      "gid://shopify/Metaobject/photo:photo-2025-11-13-001",
      "gid://shopify/Metaobject/photo:photo-2025-11-13-013",
      "gid://shopify/Metaobject/photo:photo-2025-11-13-002",
      "gid://shopify/Metaobject/photo:photo-2025-08-22-014",
      "gid://shopify/Metaobject/photo:photo-2025-08-22-016",
    ]);
    expect(JSON.parse(canonical.fields.tags)).toEqual(["test", "demo"]);
    expect(JSON.parse(canonical.fields.blocks)).toHaveLength(5);
  });

  it("writes a rows block as {type, rows:[{photos, mobile?}]} and lists its photos", () => {
    const [rowsPost] = loadPosts(
      { has: () => true },
      "src/content/__fixtures__/posts-rows",
    );
    const c = toCanonical(rowsPost, lookup);
    expect(JSON.parse(c.fields.blocks)).toEqual([
      {
        type: "rows",
        rows: [
          { photos: ["photo-2025-11-13-002", "photo-2025-11-13-003"], mobile: [1, 1] },
        ],
      },
    ]);
    expect(JSON.parse(c.fields.photos)).toEqual([
      "gid://shopify/Metaobject/photo:photo-2025-11-13-001",
      "gid://shopify/Metaobject/photo:photo-2025-11-13-002",
      "gid://shopify/Metaobject/photo:photo-2025-11-13-003",
    ]);
  });

  it("toInput wraps the canonical fields", () => {
    const input = toInput(canonical);
    expect(input.handle).toEqual({ type: "post", handle: "hello-world" });
    expect(input.metaobject.fields).toEqual(
      Object.entries(canonical.fields).map(([key, value]) => ({ key, value })),
    );
  });

  it("matches the local hash for a messy remote node", () => {
    const remote: MetaobjectNode = {
      handle: "hello-world",
      type: "post",
      fields: [
        ...Object.entries(canonical.fields).map(([key, value]) => ({
          key,
          value: ["photos", "blocks", "tags"].includes(key)
            ? messy(value)
            : value,
        })),
        { key: "redirect_from", value: '["/old/hello"]' },
        { key: "seo_description", value: null },
      ],
      capabilities: { publishable: { status: "ACTIVE" } },
    };
    expect(canonicalHash(remoteToCanonical(remote))).toBe(
      canonicalHash(canonical),
    );
  });

  it("throws when a photo GID is missing", () => {
    const missing = (key: string) =>
      key === "photo:photo-2025-11-13-013" ? undefined : lookup(key);
    expect(() => toCanonical(post, missing)).toThrow(/photo-2025-11-13-013/);
  });
});