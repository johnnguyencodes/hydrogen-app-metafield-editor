import type { MapEntry, SourcePlant } from "./photosBuild";

export type SourcePlantFull = SourcePlant & {
  title: string;
  status: string;
  descriptionHtml: string;
};

export type JournalOut = {
  date: string;
  frontmatter: Record<string, unknown>;
  body: string;
};

export type PlantOut = {
  handle: string;
  frontmatter: Record<string, unknown>;
  body: string;
  journal: JournalOut[];
};

export type BuildPlantsResult = {
  plants: PlantOut[];
  problems: string[];
  addedJournal: string[];
};

type SourceJournal = { date: string; title: string; content: string };

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function pick(obj: Record<string, unknown>, keys: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of keys) {
    const v = text(obj[key]);
    if (v !== "") out[key] = v;
  }
  return out;
}

export function buildPlants(plants: SourcePlantFull[], map: MapEntry[]): BuildPlantsResult {
  const problems: string[] = [];
  const addedJournal: string[] = [];
  const out: PlantOut[] = [];

  for (const plant of [...plants].sort((a, b) => cmp(a.handle, b.handle))) {
    const mf = (ns: string, key: string): unknown =>
      plant.metafields.find((m) => m.namespace === ns && m.key === key)?.value;
    const mine = map.filter((e) => e.plant === plant.handle);
    const byIndex = (a: MapEntry, b: MapEntry) => a.index - b.index;

    const fm: Record<string, unknown> = {
      handle: plant.handle,
      title: plant.title,
      status: plant.status.toLowerCase(),
    };
    const seo = text(mf("seo", "meta-description"));
    if (seo) fm.seo_description = seo;
    const llifle = text(mf("plant", "llifle-database-link"));
    if (llifle) fm.llifle = llifle;
    const watering = text(mf("plant", "watering-frequency"));
    if (watering) fm.watering = watering;

    const acq = (mf("plant", "acquisition") ?? {}) as Record<string, unknown>;
    const acquisition: Record<string, string> = {};
    const acqMap: [string, string][] = [
      ["method", "method"],
      ["store", "aText"],
      ["url", "aHref"],
      ["date", "date"],
      ["note", "pText"],
    ];
    for (const [to, from] of acqMap) {
      const v = text(acq[from]);
      if (v) acquisition[to] = v;
    }
    if (Object.keys(acquisition).length > 0) fm.acquisition = acquisition;

    const measurements = ((mf("plant", "measurement") ?? []) as Record<string, unknown>[]).map(
      (m) => pick(m, ["date", "height", "width", "pot"]),
    );
    if (measurements.length > 0) fm.measurements = measurements;

    const carousel = mine
      .filter((e) => e.role === "carousel")
      .sort(byIndex)
      .map((e) => e.handle);
    if (carousel.length > 0) fm.carousel = carousel;

    // Journal photos grouped by the date in their old file name.
    const photosByDate = new Map<string, string[]>();
    for (const e of mine.filter((x) => x.role === "journal").sort(byIndex)) {
      const date = /--(\d{4}-\d{2}-\d{2})--journal--/.exec(e.url)?.[1];
      if (!date) {
        problems.push(`${plant.handle}: journal photo ${e.handle} has no date in url`);
        continue;
      }
      const list = photosByDate.get(date) ?? [];
      list.push(e.handle);
      photosByDate.set(date, list);
    }

    const source = (mf("plant", "journal") ?? []) as SourceJournal[];
    const seen = new Set<string>();
    const journal: JournalOut[] = [];
    for (const entry of source) {
      if (seen.has(entry.date)) problems.push(`${plant.handle}: duplicate journal date ${entry.date}`);
      seen.add(entry.date);
      const jfm: Record<string, unknown> = { date: entry.date, title: entry.title };
      const photos = photosByDate.get(entry.date);
      if (photos?.length) jfm.photos = photos;
      journal.push({ date: entry.date, frontmatter: jfm, body: entry.content });
    }
    for (const [date, photos] of [...photosByDate].sort(([a], [b]) => cmp(a, b))) {
      if (seen.has(date)) continue;
      journal.push({ date, frontmatter: { date, title: date, photos }, body: "" });
      addedJournal.push(`${plant.handle} ${date}`);
    }
    journal.sort((a, b) => cmp(b.date, a.date));

    out.push({ handle: plant.handle, frontmatter: fm, body: plant.descriptionHtml, journal });
  }
  addedJournal.sort();
  return { plants: out, problems, addedJournal };
}
