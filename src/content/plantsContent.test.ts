import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadPhotos } from "./photos";
import { loadPlants } from "./plants";

// Every file under content/plants must pass the real parsers against content/photos.
describe("content/plants", () => {
  it("all plant and journal files parse and reference known photos", () => {
    const photos = new Set(loadPhotos().map((p) => p.handle));
    const plants = loadPlants(photos);
    expect(plants.length).toBe(readdirSync("content/plants").length);
    expect(plants.length).toBeGreaterThan(0);
  });
});
