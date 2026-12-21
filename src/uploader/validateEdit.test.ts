import { describe, expect, it } from "vitest";
import { EditError, validateEdit } from "./validateEdit";

const known = {
  camera: ["f2"],
  lens: ["nikkor"],
  film: ["gold"],
  format: ["full"],
  plant: ["fern"],
};
const H = "photo-2025-01-01-001";

const errorsOf = (input: unknown): string[] => {
  try {
    validateEdit(input, known);
  } catch (err) {
    if (err instanceof EditError) return err.errors;
    throw err;
  }
  return [];
};

describe("validateEdit", () => {
  it("returns valid changes", () => {
    const changes = [{ handle: H, patch: { alt: "x", camera: "f2", plant: "fern" } }];
    expect(validateEdit({ changes }, known)).toEqual(changes);
  });

  it("normalizes aperture and shutter and keeps empty as a clear", () => {
    const changes = [
      { handle: H, patch: { aperture: "2.8", shutter: "125" } },
      { handle: "photo-2025-01-01-002", patch: { aperture: "", shutter: " " } },
    ];
    expect(validateEdit({ changes }, known)).toEqual([
      { handle: H, patch: { aperture: "f/2.8", shutter: "1/125" } },
      { handle: "photo-2025-01-01-002", patch: { aperture: "", shutter: "" } },
    ]);
  });

  it("rejects bad aperture and shutter values", () => {
    expect(
      errorsOf({ changes: [{ handle: H, patch: { aperture: "wide", shutter: "B" } }] }),
    ).toEqual([
      `${H}: aperture: aperture must look like f/2.8`,
      `${H}: shutter: shutter must look like 1/125 or 2s`,
    ]);
  });

  it("accepts an empty alt", () => {
    expect(errorsOf({ changes: [{ handle: H, patch: { alt: "" } }] })).toEqual([]);
  });

  it("rejects non-objects and empty lists", () => {
    expect(errorsOf(null)).toHaveLength(1);
    expect(errorsOf("x")).toHaveLength(1);
    expect(errorsOf({ changes: [] })).toHaveLength(1);
  });

  it("rejects a bad handle", () => {
    expect(errorsOf({ changes: [{ handle: "../x", patch: { alt: "a" } }] })[0]).toMatch(
      /handle: must match/,
    );
  });

  it("rejects unknown fields such as date and source", () => {
    expect(errorsOf({ changes: [{ handle: H, patch: { date: "2025-01-02" } }] })).toEqual([
      `${H}: date: unknown field`,
    ]);
    expect(errorsOf({ changes: [{ handle: H, patch: { source: "x" } }] })).toHaveLength(1);
  });

  it("rejects unknown gear and plant handles and non-strings", () => {
    expect(errorsOf({ changes: [{ handle: H, patch: { camera: "x" } }] })).toEqual([
      `${H}: camera: unknown handle "x"`,
    ]);
    expect(errorsOf({ changes: [{ handle: H, patch: { plant: "x" } }] })).toHaveLength(1);
    expect(errorsOf({ changes: [{ handle: H, patch: { alt: 3 } }] })).toEqual([
      `${H}: alt: must be a string`,
    ]);
  });

  it("rejects multi-line and over-long alt", () => {
    expect(errorsOf({ changes: [{ handle: H, patch: { alt: "a\nb" } }] })).toHaveLength(1);
    expect(errorsOf({ changes: [{ handle: H, patch: { alt: "a".repeat(1001) } }] })).toHaveLength(1);
  });

  it("rejects an empty patch and a duplicate handle", () => {
    expect(errorsOf({ changes: [{ handle: H, patch: {} }] })).toHaveLength(1);
    expect(
      errorsOf({ changes: [{ handle: H, patch: { alt: "a" } }, { handle: H, patch: { alt: "b" } }] }),
    ).toEqual([`${H}: listed twice`]);
  });

  it("collects every error", () => {
    const errors = errorsOf({
      changes: [
        { handle: H, patch: { camera: "x", lens: "y" } },
        { handle: "photo-2025-01-01-002", patch: { alt: "a\nb" } },
      ],
    });
    expect(errors).toHaveLength(3);
  });
});
