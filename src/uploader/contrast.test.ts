import { describe, it, expect } from "vitest";
import { relativeLuminance, contrastRatio, contrastText, mixHex } from "./contrast";

describe("relativeLuminance", () => {
  it("maps black to 0 and white to 1", () => {
    expect(relativeLuminance("#000000")).toBe(0);
    expect(relativeLuminance("#ffffff")).toBe(1);
  });
  it("handles 3-digit hex by expanding", () => {
    expect(relativeLuminance("#fff")).toBe(1);
    expect(relativeLuminance("#000")).toBe(0);
    expect(relativeLuminance("#f00")).toBe(relativeLuminance("#ff0000"));
  });
  it("throws on invalid input", () => {
    for (const bad of ["red", "", "#12345", "#1234567", "#gggggg"]) {
      expect(() => relativeLuminance(bad)).toThrow(Error);
    }
  });
});

describe("contrastRatio", () => {
  it("is 21 for black on white", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 10);
  });
  it("is 1 for the same colour", () => {
    expect(contrastRatio("#c79a00", "#c79a00")).toBeCloseTo(1, 10);
  });
  it("is order-independent", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(
      contrastRatio("#ffffff", "#000000"),
      10
    );
    expect(contrastRatio("#c79a00", "#3d6af2")).toBeCloseTo(
      contrastRatio("#3d6af2", "#c79a00"),
      10
    );
  });
});

describe("contrastText", () => {
  it("picks black on white and white on black", () => {
    expect(contrastText("#ffffff")).toBe("#000000");
    expect(contrastText("#000000")).toBe("#ffffff");
  });
  it("picks black on #c79a00 (luminance ~0.35)", () => {
    expect(relativeLuminance("#c79a00")).toBeCloseTo(0.3525, 4);
    expect(contrastText("#c79a00")).toBe("#000000");
  });
  it("picks white on #3d6af2 (luminance ~0.177)", () => {
    expect(relativeLuminance("#3d6af2")).toBeCloseTo(0.1771, 4);
    expect(contrastText("#3d6af2")).toBe("#ffffff");
  });
  it("accepts 3-digit hex", () => {
    expect(contrastText("#fff")).toBe("#000000");
    expect(contrastText("#000")).toBe("#ffffff");
  });
  it("throws on invalid input", () => {
    expect(() => contrastText("red")).toThrow(Error);
  });
});

describe("mixHex", () => {
  it("mixes like color-mix in srgb", () => {
    expect(mixHex("#000000", "#ffffff", 50)).toBe("#808080");
    expect(mixHex("#112233", "#ffffff", 0)).toBe("#112233");
    expect(mixHex("#112233", "#ffffff", 100)).toBe("#ffffff");
  });
});
