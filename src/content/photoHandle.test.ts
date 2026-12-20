import { describe, expect, it } from "vitest";
import { nextPhotoHandle } from "./photoHandle";

function thrown(fn: () => unknown): string {
  try {
    fn();
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
  throw new Error("expected fn to throw");
}

function allHandlesFor(date: string): string[] {
  const handles: string[] = [];
  for (let index = 1; index <= 999; index++) {
    handles.push(`photo-${date}-${String(index).padStart(3, "0")}`);
  }
  return handles;
}

describe("nextPhotoHandle", () => {
  it("returns 001 for the first handle of a day", () => {
    expect(nextPhotoHandle("2025-08-22", [])).toBe("photo-2025-08-22-001");
  });

  it("fills the lowest gap, ignoring a 000 handle", () => {
    const handles = [
      "photo-2025-08-22-000",
      "photo-2025-08-22-002",
      "photo-2025-08-22-003",
    ];
    expect(nextPhotoHandle("2025-08-22", handles)).toBe(
      "photo-2025-08-22-001",
    );
  });

  it("fills a gap in the middle of a run", () => {
    const handles = ["photo-2025-08-22-001", "photo-2025-08-22-003"];
    expect(nextPhotoHandle("2025-08-22", handles)).toBe(
      "photo-2025-08-22-002",
    );
  });

  it("ignores handles of other dates and strings that do not match exactly", () => {
    const handles = [
      "photo-2024-01-15-001",
      "photo-2025-08-23-007",
      "photo-2025-08-22-01",
      "photo-2025-8-22-001",
      "junk",
    ];
    expect(nextPhotoHandle("2025-08-22", handles)).toBe(
      "photo-2025-08-22-001",
    );
  });

  it("throws naming the date when 001..999 are all used", () => {
    const message = thrown(() =>
      nextPhotoHandle("2025-08-22", allHandlesFor("2025-08-22")),
    );
    expect(message).toContain("2025-08-22");
  });

  it("throws on an invalid date", () => {
    expect(() => nextPhotoHandle("2025-02-30", [])).toThrow();
    expect(() => nextPhotoHandle("not-a-date", [])).toThrow();
    expect(() => nextPhotoHandle("", [])).toThrow();
  });
});