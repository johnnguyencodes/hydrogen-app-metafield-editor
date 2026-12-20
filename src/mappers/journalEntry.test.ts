import { describe, expect, it } from "vitest";
import { loadPlants } from "../content/plants";
import { canonicalHash } from "../sync/state";
import {
  FRAGMENT,
  MANAGED,
  remoteToCanonical,
  toCanonical,
  toInput,
} from "./journalEntry";
import type { MetaobjectNode } from "./shared";

const validRoot = "src/content/__fixtures__/plants-valid";

const gids: Record<string, string> = {
  "product:euphorbia-obesa": "gid://shopify/Product/1",
  "photo:photo-2025-08-24-002": "gid://shopify/Metaobject/2",
};
const lookup = (key: string) => gids[key];

function entries(fields: Record<string, string>) {
  return Object.entries(fields).map(([key, value]) => ({ key, value }));
}

describe("journalEntry mapper", () => {
  it("maps a journal entry", () => {
    const journal = loadPlants({ has: () => true }, validRoot)[0].journal;
    expect(toCanonical(journal[1], lookup)).toEqual({
      type: "plant_journal_entry",
      handle: "euphorbia-obesa-2025-08-24",
      fields: {
        plant: "gid://shopify/Product/1",
        date: "2025-08-24",
        title: "First flush of new growth",
        body_html: "<p>Markdown text.</p>",
        photos: '["gid://shopify/Metaobject/2"]',
        sort_key: "2025-08-24 euphorbia-obesa",
      },
    });
  });

  it("builds the metaobject input shape", () => {
    const journal = loadPlants({ has: () => true }, validRoot)[0].journal;
    const input = toInput(toCanonical(journal[1], lookup));
    expect(input.handle).toEqual({
      type: "plant_journal_entry",
      handle: "euphorbia-obesa-2025-08-24",
    });
    expect(input.metaobject.fields).toEqual([
      { key: "plant", value: "gid://shopify/Product/1" },
      { key: "date", value: "2025-08-24" },
      { key: "title", value: "First flush of new growth" },
      { key: "body_html", value: "<p>Markdown text.</p>" },
      { key: "photos", value: '["gid://shopify/Metaobject/2"]' },
      { key: "sort_key", value: "2025-08-24 euphorbia-obesa" },
    ]);
  });

  it("hashes the same as the local canonical for a remote node", () => {
    const journal = loadPlants({ has: () => true }, validRoot)[0].journal;
    const canonical = toCanonical(journal[1], lookup);
    const node: MetaobjectNode = {
      handle: "euphorbia-obesa-2025-08-24",
      type: "plant_journal_entry",
      fields: [
        ...entries(canonical.fields).filter((f) => f.key !== "photos"),
        { key: "photos", value: '[ "gid://shopify/Metaobject/2" ]' },
        { key: "legacy_id", value: "abc123" },
        { key: "notes", value: null },
      ],
    };
    const remote = remoteToCanonical(node);
    expect(canonicalHash(remote)).toBe(canonicalHash(canonical));
    expect(remote.fields).not.toHaveProperty("legacy_id");
    expect(remote.fields).not.toHaveProperty("notes");
  });

  it("throws naming the handle when a photo has no GID", () => {
    const journal = loadPlants({ has: () => true }, validRoot)[0].journal;
    const plantOnly = (key: string) =>
      key.startsWith("product:") ? gids[key] : undefined;
    expect(() => toCanonical(journal[1], plantOnly)).toThrow(
      /photo-2025-08-24-002/,
    );
  });

  it("throws naming the handle when the plant has no GID", () => {
    const journal = loadPlants({ has: () => true }, validRoot)[0].journal;
    const photosOnly = (key: string) =>
      key.startsWith("photo:") ? gids[key] : undefined;
    expect(() => toCanonical(journal[1], photosOnly)).toThrow(/euphorbia-obesa/);
  });

  it("omits photos when the entry has none", () => {
    const journal = loadPlants({ has: () => true }, validRoot)[0].journal;
    const canonical = toCanonical(journal[0], lookup);
    expect(canonical.fields).toEqual({
      plant: "gid://shopify/Product/1",
      date: "2025-09-01",
      title: "Second update",
      body_html: "<p>More text.</p>",
      sort_key: "2025-09-01 euphorbia-obesa",
    });
    expect(canonical.fields).not.toHaveProperty("photos");
  });

  it("exports the fragment and the managed keys", () => {
    expect(FRAGMENT).toContain("fragment JournalEntryMapperFields on Metaobject");
    expect([...MANAGED]).toEqual([
      "plant",
      "date",
      "title",
      "body_html",
      "photos",
      "sort_key",
    ]);
  });
});