import { describe, it, expect } from "vitest";
import { loadGear } from "./gear";

describe("loadGear", () => {
  it("loads and sorts valid gear", () => {
    const gear = loadGear(
      new Set(["photo-2025-11-13-013"]),
      "src/content/__fixtures__/gear-valid",
    );
    expect(gear.map((g) => g.handle)).toEqual(["hp5", "nikon-d850"]);
    const nikon = gear.find((g) => g.handle === "nikon-d850");
    expect(nikon?.bodyHtml).toContain("<strong>");
    expect(nikon?.summary).toBe("My digital body.");
    expect(nikon?.main_photo).toBe("photo-2025-11-13-013");
    expect(nikon?.sort_order).toBe(1);
  });

  it("rejects duplicate handles across types", () => {
    expect(() =>
      loadGear(new Set(), "src/content/__fixtures__/gear-duplicate"),
    ).toThrow(/gear\/one\.md[\s\S]*gear\/two\.md|gear\/two\.md[\s\S]*gear\/one\.md/);
  });

  it("reports bad main_photo and missing date", () => {
    expect(() =>
      loadGear(new Set(["photo-2025-11-13-013"]), "src/content/__fixtures__/gear-bad"),
    ).toThrow(/gear\/bad-photo\.md: main_photo/);
    expect(() =>
      loadGear(new Set(["photo-2025-11-13-013"]), "src/content/__fixtures__/gear-bad"),
    ).toThrow(/gear\/no-date\.md: date/);
  });
});