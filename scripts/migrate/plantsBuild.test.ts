import { describe, expect, it } from "vitest";
import type { MapEntry } from "./photosBuild";
import { buildPlants, type SourcePlantFull } from "./plantsBuild";

function entry(handle: string, role: "carousel" | "journal", index: number, date: string): MapEntry {
  return {
    handle,
    plant: "p",
    role,
    index,
    url: `https://x/files/plants--p--${date}--${role}--00${index}.webp`,
  };
}

function plant(metafields: SourcePlantFull["metafields"], status = "ACTIVE"): SourcePlantFull {
  return { handle: "p", title: "P", status, descriptionHtml: "<p>hi</p>", metafields };
}
const mf = (key: string, value: unknown, namespace = "plant") => ({ namespace, key, value });

describe("buildPlants", () => {
  it("maps acquisition keys, lowercases status, keeps key order", () => {
    const { plants } = buildPlants(
      [
        plant([
          mf("acquisition", { method: "Purchased from", pText: "", aText: "Shop", aHref: "https://s", date: "2025-01-01" }),
          mf("watering-frequency", "5 days"),
          mf("meta-description", "seo text", "seo"),
        ]),
      ],
      [],
    );
    expect(plants[0].frontmatter).toEqual({
      handle: "p",
      title: "P",
      status: "active",
      seo_description: "seo text",
      watering: "5 days",
      acquisition: { method: "Purchased from", store: "Shop", url: "https://s", date: "2025-01-01" },
    });
    expect(Object.keys(plants[0].frontmatter)).toEqual([
      "handle", "title", "status", "seo_description", "watering", "acquisition",
    ]);
    expect(plants[0].body).toBe("<p>hi</p>");
  });

  it("omits empty acquisition and measurement values", () => {
    const { plants } = buildPlants(
      [
        plant([
          mf("acquisition", { method: "", pText: " ", aText: "", aHref: "", date: "" }),
          mf("measurement", [{ height: "5 cm", width: "", pot: "", date: "2025-01-01" }]),
        ]),
      ],
      [],
    );
    expect(plants[0].frontmatter.acquisition).toBeUndefined();
    expect(plants[0].frontmatter.measurements).toEqual([{ date: "2025-01-01", height: "5 cm" }]);
  });

  it("orders the carousel by index", () => {
    const { plants } = buildPlants(
      [plant([])],
      [entry("b", "carousel", 1, "2025-02-02"), entry("a", "carousel", 0, "2025-02-02")],
    );
    expect(plants[0].frontmatter.carousel).toEqual(["a", "b"]);
  });

  it("links journal photos by url date, newest entry first", () => {
    const journal = [
      { date: "2025-01-01", title: "old", "journal-type": "journal", content: "<p>a</p>" },
      { date: "2025-03-01", title: "new", "journal-type": "journal", content: "<p>b</p>" },
    ];
    const { plants, addedJournal } = buildPlants(
      [plant([mf("journal", journal)])],
      [entry("j2", "journal", 1, "2025-03-01"), entry("j1", "journal", 0, "2025-03-01")],
    );
    expect(plants[0].journal.map((j) => j.date)).toEqual(["2025-03-01", "2025-01-01"]);
    expect(plants[0].journal[0].frontmatter).toEqual({ date: "2025-03-01", title: "new", photos: ["j1", "j2"] });
    expect(plants[0].journal[0].body).toBe("<p>b</p>");
    expect(plants[0].journal[1].frontmatter).toEqual({ date: "2025-01-01", title: "old" });
    expect(addedJournal).toEqual([]);
  });

  it("creates an entry titled with the date for photos with no matching entry", () => {
    const { plants, addedJournal } = buildPlants(
      [plant([mf("journal", [])])],
      [entry("j0", "journal", 0, "2025-07-30"), entry("j1", "journal", 1, "2025-07-30")],
    );
    expect(plants[0].journal).toEqual([
      { date: "2025-07-30", frontmatter: { date: "2025-07-30", title: "2025-07-30", photos: ["j0", "j1"] }, body: "" },
    ]);
    expect(addedJournal).toEqual(["p 2025-07-30"]);
  });

  it("reports duplicate journal dates", () => {
    const e = { date: "2025-01-01", title: "t", "journal-type": "journal", content: "" };
    const { problems } = buildPlants([plant([mf("journal", [e, e])])], []);
    expect(problems).toEqual(["p: duplicate journal date 2025-01-01"]);
  });
});
