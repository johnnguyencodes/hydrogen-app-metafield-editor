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

  describe("::rows", () => {
    const parse = (body: string, known?: Set<string>) => {
      const errors: string[] = [];
      const blocks = parseBlocks(body, "p.md", 1, errors, known);
      return { blocks, errors };
    };

    it("parses groups separated by blank lines, with optional mobile layout", () => {
      const { blocks, errors } = parse(
        "::rows\na\nb\nc\n\n\n\nmobile: 1+2\nd\ne\nf\n::",
      );
      expect(errors).toEqual([]);
      expect(blocks).toEqual([
        {
          type: "rows",
          rows: [{ photos: ["a", "b", "c"] }, { photos: ["d", "e", "f"], mobile: [1, 2] }],
        },
      ]);
      expect("mobile" in (blocks[0] as { rows: object[] }).rows[0]).toBe(false);
    });

    it("accepts mobile: 1 alone", () => {
      const { blocks, errors } = parse("::rows\nmobile: 1\na\n::");
      expect(errors).toEqual([]);
      expect(blocks).toEqual([{ type: "rows", rows: [{ photos: ["a"], mobile: [1] }] }]);
    });

    it("reports a mobile sum that does not match the group size", () => {
      expect(parse("::rows\nmobile: 1+1\na\nb\nc\n::").errors).toEqual([
        "p.md: line 2: mobile sum 2 does not match 3 photos",
      ]);
    });

    it("reports mobile numbers out of range", () => {
      expect(parse("::rows\nmobile: 4\na\nb\nc\nd\n::").errors).toEqual([
        "p.md: line 2: mobile number 4 out of range 1-3",
      ]);
      expect(parse("::rows\nmobile: 0+1\na\n::").errors).toEqual([
        "p.md: line 2: mobile number 0 out of range 1-3",
      ]);
    });

    it("reports a malformed mobile line", () => {
      expect(parse("::rows\nmobile: 1,2\na\nb\n::").errors[0]).toMatch(
        /^p\.md: line 2: invalid mobile layout/,
      );
    });

    it("reports a mobile line that is not first in its group", () => {
      expect(parse("::rows\na\nmobile: 1\n::").errors).toEqual([
        "p.md: line 3: mobile: must be the first line of a group",
      ]);
    });

    it("reports an empty group (mobile line only) and an empty rows block", () => {
      expect(parse("::rows\nmobile: 1\n::").errors).toEqual(["p.md: line 2: empty group"]);
      expect(parse("::rows\n\n::").errors).toEqual(["p.md: line 1: empty rows group"]);
    });

    it("reports unknown photo handles at their own line", () => {
      expect(parse("::rows\na\nzzz\n::", new Set(["a"])).errors).toEqual([
        'p.md: line 3: unknown photo handle "zzz"',
      ]);
    });

    it("reports invalid handles, extra words and arguments", () => {
      expect(parse("::rows\nBad_Handle\n::").errors).toEqual([
        'p.md: line 2: invalid handle "Bad_Handle"',
      ]);
      expect(parse("::rows\na b\n::").errors[0]).toMatch(/line 2: expected one photo handle/);
      expect(parse("::rows x\na\n::").errors[0]).toBe(
        "p.md: line 1: ::rows takes no arguments",
      );
    });

    it("reports unclosed rows, also when another directive ends it", () => {
      expect(parse("::rows\na").errors).toEqual(["p.md: line 1: unclosed rows group"]);
      const { blocks, errors } = parse("::rows\na\n::photo b\n::");
      expect(errors).toEqual([
        "p.md: line 1: unclosed rows group",
        'p.md: line 4: stray "::" with no open masonry group',
      ]);
      expect(blocks).toEqual([{ type: "photo", photo: "b" }]);
    });

    it("loadPosts puts rows photos in the photos list and checks handles with a line", () => {
      const all = new Set([
        "photo-2025-11-13-001",
        "photo-2025-11-13-002",
        "photo-2025-11-13-003",
      ]);
      const [post] = loadPosts(all, "src/content/__fixtures__/posts-rows");
      expect(post.blocks[0]).toEqual({
        type: "rows",
        rows: [
          { photos: ["photo-2025-11-13-002", "photo-2025-11-13-003"], mobile: [1, 1] },
        ],
      });
      expect(post.photos).toEqual([
        "photo-2025-11-13-001",
        "photo-2025-11-13-002",
        "photo-2025-11-13-003",
      ]);
      const missing = new Set(["photo-2025-11-13-001", "photo-2025-11-13-002"]);
      expect(() => loadPosts(missing, "src/content/__fixtures__/posts-rows")).toThrow(
        /posts\/rows\.md: line 13: unknown photo handle "photo-2025-11-13-003"/,
      );
    });
  });
});
