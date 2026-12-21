import { describe, it, expect } from "vitest";
import { groupGearByMount, type GearOption } from "./gearGroups";

const items: GearOption[] = [
  { handle: "a7riv", name: "Sony a7R IV", mount: "E" },
  { handle: "5d4", name: "Canon EOS 5D Mark IV", mount: "EF" },
  { handle: "xm5", name: "Fujifilm X-M5", mount: "X-mount" },
  { handle: "film1", name: "Hasselblad 500C/M", mount: "V-system" },
  { handle: "unknown1", name: "Mystery Lens" },
];

describe("groupGearByMount", () => {
  it("groups by trimmed mount and sorts groups by label, options by name", () => {
    const groups = groupGearByMount([
      { handle: "b", name: "Beta body", mount: " EF " },
      { handle: "a", name: "Alpha body", mount: "EF" },
      { handle: "c", name: "Gamma body", mount: "EF" },
      { handle: "z", name: "Zeta body", mount: "X" },
      { handle: "n", name: "No mount body" },
    ]);
    expect(groups.map((g) => g.label)).toEqual(["EF", "X", "Other"]);
    expect(groups[0].options.map((o) => o.name)).toEqual(["Alpha body", "Beta body", "Gamma body"]);
    expect(groups[1].options.map((o) => o.name)).toEqual(["Zeta body"]);
    expect(groups[2].options.map((o) => o.name)).toEqual(["No mount body"]);
  });

  it("puts preferredMount group first", () => {
    const groups = groupGearByMount(items, "V-system");
    expect(groups[0].label).toBe("V-system");
    expect(groups.map((g) => g.label)).toEqual(["V-system", "E", "EF", "X-mount", "Other"]);
  });

  it("keeps Other last even when it sorts alphabetically first", () => {
    const groups = groupGearByMount([...items].sort((a, b) => a.name.localeCompare(b.name)));
    expect(groups[groups.length - 1].label).toBe("Other");
  });

  it("ignores unknown preferredMount", () => {
    const groups = groupGearByMount(items, "Nonexistent");
    expect(groups[0].label).toBe("E");
    expect(groups[groups.length - 1].label).toBe("Other");
  });

  it("returns empty array for empty input", () => {
    expect(groupGearByMount([])).toEqual([]);
  });

  it("does not mutate the input", () => {
    const original = [
      { handle: "b", name: "Beta", mount: "EF" },
      { handle: "a", name: "Alpha", mount: "EF" },
    ];
    const snapshot = structuredClone(original);
    groupGearByMount(original, "EF");
    expect(original).toEqual(snapshot);
    expect(original[0]).toBe(original[0]);
    expect(original.map((o) => o.name)).toEqual(["Beta", "Alpha"]);
  });
});