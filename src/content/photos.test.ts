import { describe, expect, it } from "vitest";
import { loadPhotos, photoMap } from "./photos";

const validRoot = "src/content/__fixtures__/photos-valid";
const invalidRoot = "src/content/__fixtures__/photos-invalid";

function thrown(fn: () => unknown): string {
  try {
    fn();
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
  throw new Error("expected fn to throw");
}

describe("loadPhotos", () => {
  it("loads the valid set, sorted by handle", () => {
    const photos = loadPhotos(validRoot);
    expect(photos.map((photo) => photo.handle)).toEqual([
      "photo-2024-01-15-001",
      "photo-2025-08-22-012",
      "photo-2025-08-23-001",
    ]);
  });

  it("turns a numeric iso into a string", () => {
    const photos = loadPhotos(validRoot);
    expect(photos[1].iso).toBe("400");
  });

  it("photoMap looks photos up by handle", () => {
    const map = photoMap(loadPhotos(validRoot));
    expect(map.size).toBe(3);
    expect(map.get("photo-2025-08-22-012")?.alt).toBe(
      "Morning fog over the ridge",
    );
    expect(map.get("photo-2025-08-23-001")?.plant).toBe("maidenhair-fern");
  });

  it("collects errors from every bad file", () => {
    const message = thrown(() => loadPhotos(invalidRoot));
    expect(message).toContain("bad-handle.md");
    expect(message).toContain("plant-with-camera.md");
    expect(message).toContain("handle:");
    expect(message).toContain("camera");
  });

  it("rejects a duplicate handle, naming both files", () => {
    expect(() => loadPhotos(invalidRoot)).toThrow(
      /repeat\.md: handle: duplicate handle, also in photos\/2025\/plant-with-camera\.md/,
    );
  });

  it("rejects a plant photo with a camera field", () => {
    expect(() => loadPhotos(invalidRoot)).toThrow(
      /plant-with-camera\.md: camera/,
    );
  });
});
