import { describe, expect, it } from "vitest";
import { loadPosts, parseBlocks } from "./posts";

describe("loadPosts", () => {
  it("parses a valid post with all four block types", () => {
    const photos = new Set([
      "photo-2025-11-13-001",
      "photo-2025-11-13-002",
      "photo-2025-11-13-013",
      "photo-2025-08-22-014",
      "photo-2025-08-22-016",
    ]);
    const posts = loadPosts(photos, "src/content/__fixtures__/posts-valid");
    expect(posts).toHaveLength(1);
    const post = posts[0];
    expect(post.handle).toBe("hello-world");
    expect(post.blocks).toEqual([
      { type: "text", html: expect.any(String) },
      { type: "photo", photo: "photo-2025-11-13-013" },
      {
        type: "two_up",
        photos: ["photo-2025-11-13-002", "photo-2025-11-13-001"],
      },
      {
        type: "masonry",
        items: [
          { photo: "photo-2025-08-22-014", preset: "small-third" },
          { photo: "photo-2025-08-22-016", preset: "half" },
        ],
      },
      { type: "text", html: expect.any(String) },
    ]);
    // hero first, de-duplicated keeping first occurrence
    expect(post.photos).toEqual([
      "photo-2025-11-13-001",
      "photo-2025-11-13-013",
      "photo-2025-11-13-002",
      "photo-2025-08-22-014",
      "photo-2025-08-22-016",
    ]);
  });

  it("reports an unknown masonry preset with the file line number", () => {
    const photos = new Set(["photo-2025-08-22-014"]);
    expect(() =>
      loadPosts(photos, "src/content/__fixtures__/posts-bad-preset"),
    ).toThrow(/posts\/bad-preset\.md: line 11: .*huge/);
  });

  it("reports unclosed masonry at the ::masonry line", () => {
    const photos = new Set(["photo-2025-08-22-014"]);
    expect(() => loadPosts(photos, "src/content/__fixtures__/posts-unclosed")).toThrow(
      /posts\/unclosed\.md: line 10: .*unclosed masonry/,
    );
  });

  it("reports a slug that does not match the file name and an unknown hero", () => {
    const photos = new Set(["photo-2025-11-13-001"]);
    expect(() => loadPosts(photos, "src/content/__fixtures__/posts-bad-meta")).toThrow(
      /posts\/bad-meta\.md: slug: must equal the file name "bad-meta"/,
    );
    expect(() => loadPosts(photos, "src/content/__fixtures__/posts-bad-meta")).toThrow(
      /posts\/bad-meta\.md: hero: unknown photo handle "unknown-hero-123"/,
    );
  });

  it("ends an open masonry at the next directive and reports it", () => {
    const errors: string[] = [];
    const blocks = parseBlocks("::masonry\n  a half\n::photo b\n::", "p.md", 1, errors);
    expect(errors).toEqual([
      "p.md: line 1: unclosed masonry group",
      'p.md: line 4: stray "::" with no open masonry group',
    ]);
    expect(blocks).toEqual([{ type: "photo", photo: "b" }]);
  });

  it("checks body photos even when the frontmatter is invalid", () => {
    expect(() =>
      loadPosts(new Set(), "src/content/__fixtures__/posts-bad-both"),
    ).toThrow(/title:[\s\S]*body: unknown photo handle "photo-nope"/);
  });

  it("defaults draft to false and reads draft: true", () => {
    const valid = loadPosts(
      new Set(["photo-2025-11-13-001", "photo-2025-11-13-013", "photo-2025-11-13-002", "photo-2025-08-22-014", "photo-2025-08-22-016"]),
      "src/content/__fixtures__/posts-valid",
    );
    expect(valid[0].draft).toBe(false);
    const draft = loadPosts(new Set(["photo-2025-08-22-038"]), "src/content/__fixtures__/posts-draft");
    expect(draft[0].draft).toBe(true);
  });
});
