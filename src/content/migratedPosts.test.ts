import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadPosts } from "./posts";

// Photo files may not be in content/photos yet (they come from the photos
// migration), so the photo-exists check is skipped; handle format is still checked.
const anyPhoto = { has: () => true };

// Snapshot of app/assets/imageData20250822.ts (group order as used by the page).
const layout = JSON.parse(
  readFileSync("src/content/__fixtures__/layout20250822.json", "utf8"),
) as { order: string[]; groups: Record<string, [string, string][]> };

const CLASS_TO_PRESET: Record<string, string> = {
  "col-span-12 md:col-span-8 md:col-start-3 lg:col-span-6 lg:col-start-4": "center-half",
  "col-span-6 md:col-span-4 md:col-start-3": "small-third",
  "col-span-6 md:col-span-4": "small-third",
  "col-span-12 lg:col-span-6 lg:col-start-3": "center-half",
  "col-span-6 lg:col-span-3": "small-quarter",
  "col-span-12 lg:col-span-8 lg:col-start-3": "center-two-thirds",
  "col-span-12 lg:col-span-6 lg:col-start-4": "center-half",
  "col-span-12 md:col-span-4": "third",
  "col-span-12 md:col-span-8": "two-thirds",
  "col-span-12 md:col-span-8 md:col-start-3": "center-two-thirds",
  "col-span-12 sm:col-span-6": "half",
  "col-span-6 md:col-span-3": "small-quarter",
  "col-span-6 sm:col-span-3": "small-quarter",
};

describe("content/posts", () => {
  const posts = loadPosts(anyPhoto);

  it("parses every migrated post", () => {
    expect(posts.map((p) => p.slug)).toEqual([
      "fertilizer-and-watering",
      "first-d850-pictures",
      "first-landscapes",
      "first-two-rolls",
      "javascript-for-beginners",
      "knowledge-center",
      "plant-shelf-setup-and-care",
      "recommended-sellers",
      "soil",
    ]);
  });

  it("keeps plant posts as drafts at their existing URL slug, with no redirect", () => {
    const plants = posts.filter((p) => p.section === "plants");
    expect(plants).toHaveLength(5);
    for (const p of plants) {
      expect(p.draft).toBe(true);
      expect(p.redirect_from).toEqual([]);
    }
  });

  it("keeps the 2025-08-22 post as a hidden draft with all 13 groups", () => {
    const post = posts.find((p) => p.slug === "javascript-for-beginners")!;
    expect(post.draft).toBe(true);
    expect(post.redirect_from).toEqual(["/photography/20250822"]);
    expect(post.blocks.filter((b) => b.type === "masonry")).toHaveLength(13);
  });

  it("reproduces the photo order and presets of imageData20250822.ts", () => {
    const post = posts.find((p) => p.slug === "javascript-for-beginners")!;
    const actual = post.blocks.flatMap((b) => (b.type === "masonry" ? [b.items] : []));
    const expected = layout.order.map((name) =>
      layout.groups[name].map(([photo, cls]) => ({ photo, preset: CLASS_TO_PRESET[cls] })),
    );
    expect(actual).toEqual(expected);
  });
});
