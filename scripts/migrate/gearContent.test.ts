import { describe, expect, it } from "vitest";
import { loadGear } from "../../src/content/gear";
import { loadPhotos } from "../../src/content/photos";

describe("content/gear", () => {
  const photos = loadPhotos("content/");
  const gear = loadGear(new Set(photos.map((p) => p.handle)), "content/");

  it("every gear file passes the gear parser", () => {
    expect(gear.length).toBeGreaterThan(0);
  });

  it("every gear handle used by a photo has a gear file of that type", () => {
    const have = new Set(gear.map((g) => `${g.type}:${g.handle}`));
    const wanted: [string, "camera" | "lens" | "film" | "format"][] = [
      ["camerabody", "camera"],
      ["lens", "lens"],
      ["filmstock", "film"],
      ["filmformat", "format"],
    ];
    for (const photo of photos) {
      for (const [type, field] of wanted) {
        const handle = photo[field];
        if (handle !== undefined) expect(have, `${photo.handle} ${field}`).toContain(`${type}:${handle}`);
      }
    }
  });
});
