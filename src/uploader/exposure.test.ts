import { describe, it, expect } from "vitest";
import {
  APERTURE_VALUES,
  SHUTTER_VALUES,
  normalizeAperture,
  normalizeShutter,
} from "./exposure";

const ok = (value: string | undefined) => ({ ok: true, value });

describe("normalizeAperture", () => {
  it("keeps every dropdown value unchanged", () => {
    for (const v of APERTURE_VALUES) expect(normalizeAperture(v)).toEqual(ok(v));
  });
  it("accepts typed variants", () => {
    for (const t of ["2.8", "f2.8", "f/2.8", "F 2.8", "f/ 2.8", " 2.8 "]) {
      expect(normalizeAperture(t)).toEqual(ok("f/2.8"));
    }
  });
  it("treats empty as cleared", () => {
    expect(normalizeAperture("  ")).toEqual(ok(undefined));
  });
  it("rejects junk", () => {
    for (const t of ["abc", "f/", "0", "f/0", "-2", "f/2.", "f/2.8x"]) {
      expect(normalizeAperture(t).ok).toBe(false);
    }
  });
});

describe("normalizeShutter", () => {
  it("keeps every dropdown value unchanged", () => {
    for (const v of SHUTTER_VALUES) expect(normalizeShutter(v)).toEqual(ok(v));
  });
  it("accepts typed variants", () => {
    for (const t of ["125", "1/125", "1/125s", " 1/125 "]) {
      expect(normalizeShutter(t)).toEqual(ok("1/125"));
    }
    expect(normalizeShutter("2 s")).toEqual(ok("2s"));
    expect(normalizeShutter("30s")).toEqual(ok("30s"));
    expect(normalizeShutter("2")).toEqual(ok("1/2"));
  });
  it("treats empty as cleared", () => {
    expect(normalizeShutter("")).toEqual(ok(undefined));
  });
  it("rejects junk and B", () => {
    for (const t of ["abc", "f/", "0", "1/0", "0s", "-2", "B", "1/"]) {
      expect(normalizeShutter(t).ok).toBe(false);
    }
  });
});
