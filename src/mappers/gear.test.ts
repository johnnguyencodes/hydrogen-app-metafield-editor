import { describe, expect, it } from "vitest";
import { loadGear } from "../content/gear";
import { canonicalHash } from "../sync/state";
import {
  FRAGMENT,
  MANAGED,
  remoteToCanonical,
  toCanonical,
  toInput,
} from "./gear";
import type { MetaobjectNode } from "./shared";

const validRoot = "src/content/__fixtures__/gear-valid";

const gids: Record<string, string> = {
  "photo:photo-2025-11-13-013": "gid://shopify/Metaobject/1",
};
const lookup = (key: string) => gids[key];

function entries(fields: Record<string, string>) {
  return Object.entries(fields).map(([key, value]) => ({ key, value }));
}

describe("gear mapper", () => {
  it("ignores the editor-only mount field", () => {
    const [base] = loadGear({ has: () => true }, validRoot);
    expect(toCanonical({ ...base, mount: "Nikon F" }, lookup)).toEqual(
      toCanonical(base, lookup),
    );
  });

  it("maps a gear entry", () => {
    const gear = loadGear({ has: () => true }, validRoot);
    expect(toCanonical(gear[1], lookup)).toEqual({
      type: "camerabody",
      handle: "nikon-d850",
      status: "ACTIVE",
      fields: {
        display_name: "Nikon D850",
        summary: "My digital body.",
        body_html: "<p>A <strong>great</strong> digital body.</p>",
        main_photo: "gid://shopify/Metaobject/1",
        sort_order: "1",
        date: "2024-03-01",
      },
    });
  });

  it("builds the metaobject input shape", () => {
    const gear = loadGear({ has: () => true }, validRoot);
    const input = toInput(toCanonical(gear[1], lookup));
    expect(input.handle).toEqual({
      type: "camerabody",
      handle: "nikon-d850",
    });
    expect(input.metaobject.fields).toEqual([
      { key: "display_name", value: "Nikon D850" },
      { key: "summary", value: "My digital body." },
      { key: "body_html", value: "<p>A <strong>great</strong> digital body.</p>" },
      { key: "main_photo", value: "gid://shopify/Metaobject/1" },
      { key: "sort_order", value: "1" },
      { key: "date", value: "2024-03-01" },
    ]);
  });

  it("sends the publishable status ACTIVE for every gear entry", () => {
    const gear = loadGear({ has: () => true }, validRoot);
    for (const g of gear) {
      const input = toInput(toCanonical(g, lookup));
      expect(input.metaobject.capabilities).toEqual({
        publishable: { status: "ACTIVE" },
      });
    }
    expect(FRAGMENT).toContain("capabilities { publishable { status } }");
  });

  it("round-trips the status: ACTIVE remote is stable, DRAFT remote differs", () => {
    const gear = loadGear({ has: () => true }, validRoot);
    const canonical = toCanonical(gear[0], lookup);
    const node = (status: "ACTIVE" | "DRAFT"): MetaobjectNode => ({
      handle: "hp5",
      type: "filmstock",
      fields: entries(canonical.fields),
      capabilities: { publishable: { status } },
    });
    expect(canonicalHash(remoteToCanonical(node("ACTIVE")))).toBe(
      canonicalHash(canonical),
    );
    expect(canonicalHash(remoteToCanonical(node("DRAFT")))).not.toBe(
      canonicalHash(canonical),
    );
  });

  it("hashes the same as the local canonical for a remote node", () => {
    const gear = loadGear({ has: () => true }, validRoot);
    const canonical = toCanonical(gear[0], lookup);
    const node: MetaobjectNode = {
      handle: "hp5",
      type: "filmstock",
      fields: [
        ...entries(canonical.fields),
        { key: "legacy_id", value: "abc123" },
        { key: "summary", value: null },
        { key: "main_photo", value: null },
        { key: "sort_order", value: null },
      ],
      capabilities: { publishable: { status: "ACTIVE" } },
    };
    const remote = remoteToCanonical(node);
    expect(canonicalHash(remote)).toBe(canonicalHash(canonical));
    expect(remote.fields).not.toHaveProperty("legacy_id");
  });

  it("throws naming the handle when main_photo has no GID", () => {
    const gear = loadGear({ has: () => true }, validRoot);
    expect(() => toCanonical(gear[1], () => undefined)).toThrow(
      /photo-2025-11-13-013/,
    );
  });

  it("omits absent main_photo and summary", () => {
    const gear = loadGear({ has: () => true }, validRoot);
    const canonical = toCanonical(gear[0], lookup);
    expect(canonical.fields).toEqual({
      display_name: "Ilford HP5",
      body_html: "<p>Classic <strong>black and white</strong> film.</p>",
      date: "2023-01-15",
    });
    expect(canonical.fields).not.toHaveProperty("main_photo");
    expect(canonical.fields).not.toHaveProperty("summary");
  });

  it("exports the fragment and the managed keys", () => {
    expect(FRAGMENT).toContain("fragment GearMapperFields on Metaobject");
    expect([...MANAGED]).toEqual([
      "display_name",
      "summary",
      "body_html",
      "main_photo",
      "sort_order",
      "date",
    ]);
  });
});