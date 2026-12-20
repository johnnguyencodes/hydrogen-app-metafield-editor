import { describe, expect, it } from "vitest";
import { loadPhotos } from "../../src/content/photos";
import { renderMap } from "./photos";

describe("renderMap", () => {
  it("groups handles per plant by role, in order", () => {
    const text = renderMap([
      { handle: "photo-2025-01-01-001", plant: "b", role: "carousel", index: 0, url: "u1" },
      { handle: "photo-2025-01-01-002", plant: "a", role: "journal", index: 0, url: "u2" },
      { handle: "photo-2025-01-01-003", plant: "b", role: "carousel", index: 1, url: "u3" },
    ]);
    const parsed = JSON.parse(text);
    expect(Object.keys(parsed.byPlant)).toEqual(["a", "b"]);
    expect(parsed.byPlant.b).toEqual({
      carousel: ["photo-2025-01-01-001", "photo-2025-01-01-003"],
      journal: [],
    });
    expect(text.endsWith("\n")).toBe(true);
  });
});

describe("migrated content/photos", () => {
  it("every committed photo file passes the P2 parser", () => {
    const photos = loadPhotos("content/");
    expect(photos.length).toBeGreaterThanOrEqual(668);
    const photography = photos.filter((p) => p.kind === "photography");
    for (const p of photography) {
      expect([p.camera, p.lens, p.film, p.format].every(Boolean)).toBe(true);
    }
  });
});
