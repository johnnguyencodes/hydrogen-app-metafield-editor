import { describe, expect, it } from "vitest";
import { loadPlants } from "./plants";

const validPhotos = new Set(["photo-2025-08-24-000", "photo-2025-08-24-002"]);

describe("loadPlants", () => {
  it("loads a valid plant with journal newest first", () => {
    const plants = loadPlants(
      validPhotos,
      "src/content/__fixtures__/plants-valid",
    );
    expect(plants).toHaveLength(1);
    const plant = plants[0]!;
    expect(plant.handle).toBe("euphorbia-obesa");
    expect(plant.title).toBe("Euphorbia obesa");
    expect(plant.status).toBe("active");
    expect(plant.acquisition).toEqual({
      method: "Purchased from",
      store: "ShopCactism @ Etsy",
      url: "https://www.etsy.com/shop/ShopCactism",
      date: "2024-10-13",
      note: "",
    });
    expect(plant.measurements).toEqual([
      { date: "2025-01-01", height: "5 cm", width: "5 cm", pot: '3" plastic' },
    ]);
    expect(plant.carousel).toEqual(["photo-2025-08-24-000"]);
    expect(plant.bodyHtml).toContain("<strong>Markdown</strong>");
    expect(plant.journal).toHaveLength(2);
    expect(plant.journal.map((e) => e.date)).toEqual(["2025-09-01", "2025-08-24"]);
    expect(plant.journal[1]!.handle).toBe("euphorbia-obesa-2025-08-24");
    expect(plant.journal[1]!.photos).toEqual(["photo-2025-08-24-002"]);
    expect(plant.journal[1]!.bodyHtml).toContain("<p>Markdown text.</p>");
  });

  it("sorts same-date journal entries by numeric suffix descending", () => {
    const plants = loadPlants(
      new Set(),
      "src/content/__fixtures__/plants-same-date",
    );
    expect(plants).toHaveLength(1);
    expect(plants[0]!.journal.map((e) => e.handle)).toEqual([
      "euphorbia-obesa-2025-08-24-10",
      "euphorbia-obesa-2025-08-24-2",
      "euphorbia-obesa-2025-08-24",
    ]);
  });

  it("collects errors for bad handle, unknown carousel photo and missing title", () => {
    let message = "";
    try {
      loadPlants(
        new Set(["photo-2025-08-24-002"]),
        "src/content/__fixtures__/plants-bad",
      );
    } catch (err) {
      message = err instanceof Error ? err.message : String(err);
    }
    expect(message).toContain(
      'plants/euphorbia-obesa/index.md: handle: must equal folder name "euphorbia-obesa"',
    );
    expect(message).toContain(
      'plants/euphorbia-obesa/index.md: carousel: unknown photo handle "photo-does-not-exist"',
    );
    expect(message).toContain(
      "plants/euphorbia-obesa/journal/2025-08-24.md: title:",
    );
  });
});