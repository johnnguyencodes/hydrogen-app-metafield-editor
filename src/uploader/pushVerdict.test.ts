import { describe, expect, it } from "vitest";
import { buildCommitMessage, previewVerdict, type PlanEntry } from "./pushVerdict";

const makeEntry = (
  key: string,
  action: PlanEntry["action"],
  extra: Partial<PlanEntry> = {},
): PlanEntry => ({ key, type: "product", handle: key, action, ...extra });

describe("previewVerdict", () => {
  it("allows a plan with create or update entries", () => {
    const plan = [
      makeEntry("products/a", "create"),
      makeEntry("products/b", "update"),
      makeEntry("products/c", "skip"),
    ];
    expect(previewVerdict(plan)).toEqual({
      canApply: true,
      reasons: [],
      counts: { create: 1, update: 1, skip: 1 },
    });
  });

  it("never blocks on skip, orphan or adopt-needed entries", () => {
    const plan = [
      makeEntry("products/a", "skip"),
      makeEntry("products/b", "orphan"),
      makeEntry("products/c", "adopt-needed"),
      makeEntry("products/d", "create"),
    ];
    const result = previewVerdict(plan);
    expect(result.canApply).toBe(true);
    expect(result.reasons).toEqual([]);
    expect(result.counts).toEqual({ skip: 1, orphan: 1, "adopt-needed": 1, create: 1 });
  });

  it("blocks on refuse entries with the entry note", () => {
    const plan = [
      makeEntry("products/a", "refuse", { note: "admin changed title" }),
      makeEntry("products/b", "create"),
    ];
    expect(previewVerdict(plan)).toEqual({
      canApply: false,
      reasons: ["products/a: admin changed title"],
      counts: { refuse: 1, create: 1 },
    });
  });

  it("blocks on refuse entries with the default note", () => {
    const plan = [
      makeEntry("products/a", "refuse"),
      makeEntry("products/b", "create"),
    ];
    expect(previewVerdict(plan).reasons).toEqual(["products/a: admin changed; run pull"]);
  });

  it("blocks on conflict entries", () => {
    const plan = [
      makeEntry("products/a", "conflict"),
      makeEntry("products/b", "conflict", { note: "both changed" }),
      makeEntry("products/c", "update"),
    ];
    const result = previewVerdict(plan);
    expect(result.canApply).toBe(false);
    expect(result.reasons).toEqual([
      "products/a: file and admin both changed",
      "products/b: both changed",
    ]);
    expect(result.counts).toEqual({ conflict: 2, update: 1 });
  });

  it("blocks on error entries", () => {
    const plan = [
      makeEntry("products/a", "error", { note: "bad handle" }),
      makeEntry("products/b", "create"),
    ];
    const result = previewVerdict(plan);
    expect(result.canApply).toBe(false);
    expect(result.reasons).toEqual(["products/a: bad handle"]);
    expect(result.counts).toEqual({ error: 1, create: 1 });
  });

  it("blocks on error entries with the default note", () => {
    const plan = [
      makeEntry("products/a", "error"),
      makeEntry("products/b", "create"),
    ];
    expect(previewVerdict(plan).reasons).toEqual(["products/a: error"]);
  });

  it("blocks when there is nothing to write", () => {
    const plan = [makeEntry("products/a", "skip"), makeEntry("products/b", "orphan")];
    const result = previewVerdict(plan);
    expect(result.canApply).toBe(false);
    expect(result.reasons).toEqual(["Nothing to push."]);
    expect(result.counts).toEqual({ skip: 1, orphan: 1 });
  });

  it("counts only the actions that occur", () => {
    const plan = [makeEntry("products/a", "create"), makeEntry("products/b", "create")];
    expect(previewVerdict(plan).counts).toEqual({ create: 2 });
  });
});

describe("buildCommitMessage", () => {
  it("uses a singular subject for one changed entry", () => {
    const plan = [makeEntry("products/a", "create")];
    expect(buildCommitMessage(plan)).toBe("Push from gallery: 1 update\n\n- product products/a (create)");
  });

  it("uses a plural subject for multiple changed entries", () => {
    const plan = [makeEntry("products/a", "create"), makeEntry("products/b", "update")];
    expect(buildCommitMessage(plan)).toBe(
      "Push from gallery: 2 updates\n\n- product products/a (create)\n- product products/b (update)",
    );
  });

  it("sorts changed entries by key", () => {
    const plan = [
      makeEntry("products/c", "create"),
      makeEntry("products/a", "update"),
      makeEntry("products/b", "create"),
    ];
    expect(buildCommitMessage(plan)).toBe(
      "Push from gallery: 3 updates\n\n" +
        "- product products/a (update)\n" +
        "- product products/b (create)\n" +
        "- product products/c (create)",
    );
  });

  it("excludes skip, orphan and adopt-needed entries", () => {
    const plan = [
      makeEntry("products/a", "skip"),
      makeEntry("products/b", "create"),
      makeEntry("products/c", "orphan"),
      makeEntry("products/d", "adopt-needed"),
      makeEntry("products/e", "update"),
    ];
    expect(buildCommitMessage(plan)).toBe(
      "Push from gallery: 2 updates\n\n- product products/b (create)\n- product products/e (update)",
    );
  });

  it("never includes a Co-Authored-By trailer", () => {
    const plan = [makeEntry("products/a", "create"), makeEntry("products/b", "update")];
    expect(buildCommitMessage(plan)).not.toContain("Co-Authored-By");
  });

  it("returns just the subject for an empty plan", () => {
    expect(buildCommitMessage([])).toBe("Push from gallery: 0 updates");
  });

  it("has no trailing newline", () => {
    const plan = [makeEntry("products/a", "create")];
    expect(buildCommitMessage(plan).endsWith("\n")).toBe(false);
  });
});