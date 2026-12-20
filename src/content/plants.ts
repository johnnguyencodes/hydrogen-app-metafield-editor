import { z } from "zod";
import { renderMarkdown } from "../lib/markdown";
import {
  DEFAULT_CONTENT_ROOT,
  type HandleLookup,
  handleSchema,
  dateSchema,
  listMarkdown,
  readMarkdown,
  validate,
  throwIfErrors,
} from "./shared";

export type JournalEntry = {
  handle: string;
  plant: string;
  date: string;
  title: string;
  photos: string[];
  body: string;
  bodyHtml: string;
};

export type Acquisition = {
  method?: string;
  store?: string;
  url?: string;
  date?: string;
  note?: string;
};

export type Measurement = {
  date: string;
  height?: string;
  width?: string;
  pot?: string;
};

export type Plant = {
  handle: string;
  title: string;
  status?: string;
  seo_description?: string;
  llifle?: string;
  watering?: string;
  acquisition?: Acquisition;
  measurements: Measurement[];
  carousel: string[];
  body: string;
  bodyHtml: string;
  journal: JournalEntry[];
};

const acquisitionSchema = z
  .strictObject({
    method: z.string().optional(),
    store: z.string().optional(),
    url: z.string().optional(),
    date: dateSchema.optional(),
    note: z.string().optional(),
  })
  .optional();

const measurementSchema = z.strictObject({
  date: dateSchema,
  height: z.string().optional(),
  width: z.string().optional(),
  pot: z.string().optional(),
});

const indexSchema = z.strictObject({
  handle: handleSchema,
  title: z.string().min(1),
  status: z.string().optional(),
  seo_description: z.string().optional(),
  llifle: z.string().optional(),
  watering: z.string().optional(),
  acquisition: acquisitionSchema,
  measurements: z.array(measurementSchema).default([]),
  carousel: z.array(handleSchema).default([]),
});

const journalSchema = z.strictObject({
  date: dateSchema,
  title: z.string().min(1),
  photos: z.array(handleSchema).default([]),
});

const journalFilename = /^(\d{4}-\d{2}-\d{2})(?:-([2-9]|[1-9]\d+))?\.md$/;

function checkHandles(
  raw: Record<string, unknown>,
  field: string,
  photos: HandleLookup,
  errors: string[],
  file: string,
): void {
  const value = raw[field];
  if (!Array.isArray(value)) return;
  for (const handle of value) {
    if (typeof handle !== "string") continue;
    if (!photos.has(handle)) {
      errors.push(`${file}: ${field}: unknown photo handle "${handle}"`);
    }
  }
}

export function loadPlants(
  photos: HandleLookup,
  root: string = DEFAULT_CONTENT_ROOT,
): Plant[] {
  const errors: string[] = [];
  const files = listMarkdown(root, "plants", { recursive: true });

  // Group files by plant folder (the second path segment).
  const byFolder = new Map<string, string[]>();
  for (const file of files) {
    const parts = file.split("/"); // plants/<plant>/<...>.md
    const folder = parts[1];
    if (!byFolder.has(folder)) byFolder.set(folder, []);
    byFolder.get(folder)!.push(file);
  }

  const plants: Plant[] = [];

  for (const [plant, plantFiles] of byFolder) {
    const indexFile = plantFiles.find((f) => f === `plants/${plant}/index.md`);
    const journalFiles = plantFiles.filter((f) => f !== indexFile);

    // Validate journal files first (independent of the index).
    const parsedJournal: { entry: JournalEntry; suffix: number }[] = [];
    for (const file of journalFiles) {
      const rel = file.slice("plants/".length); // <plant>/<rest>
      const parts = rel.split("/");
      const name = parts[parts.length - 1];
      const stem = name.slice(0, -".md".length);
      const fileMatch = journalFilename.exec(name);
      if (parts.length !== 3 || parts[1] !== "journal" || !fileMatch) {
        errors.push(`${file}: path: expected plants/${plant}/journal/<date>[-<n>].md`);
        continue;
      }
      const parsed = readMarkdown(root, file, errors);
      if (!parsed) continue;
      checkHandles(parsed.data, "photos", photos, errors, file);
      const entry = validate(journalSchema, parsed.data, file, errors);
      if (!entry) continue;
      if (entry.date !== fileMatch[1]) {
        errors.push(`${file}: date: filename date ${fileMatch[1]} does not match frontmatter date ${entry.date}`);
        continue;
      }
      parsedJournal.push({
        entry: {
          handle: `${plant}-${stem}`,
          plant,
          date: entry.date,
          title: entry.title,
          photos: entry.photos,
          body: parsed.body,
          bodyHtml: renderMarkdown(parsed.body),
        },
        suffix: fileMatch[2] ? Number(fileMatch[2]) : 1,
      });
    }

    parsedJournal.sort((a, b) => {
      if (a.entry.date !== b.entry.date) return a.entry.date < b.entry.date ? 1 : -1;
      return b.suffix - a.suffix;
    });
    const journal: JournalEntry[] = parsedJournal.map((p) => p.entry);

    if (journalFiles.length > 0 && !indexFile) {
      errors.push(`plants/${plant}/index.md: path: folder has journal files but no index.md`);
      continue;
    }
    if (!indexFile) continue;

    const parsed = readMarkdown(root, indexFile, errors);
    if (!parsed) continue;
    checkHandles(parsed.data, "carousel", photos, errors, indexFile);
    const data = validate(indexSchema, parsed.data, indexFile, errors);
    if (!data) continue;
    if (data.handle !== plant) {
      errors.push(`${indexFile}: handle: must equal folder name "${plant}"`);
      continue;
    }

    plants.push({
      handle: data.handle,
      title: data.title,
      status: data.status,
      seo_description: data.seo_description,
      llifle: data.llifle,
      watering: data.watering,
      acquisition: data.acquisition,
      measurements: data.measurements,
      carousel: data.carousel,
      body: parsed.body,
      bodyHtml: renderMarkdown(parsed.body),
      journal,
    });
  }

  throwIfErrors("plants", errors);
  plants.sort((a, b) => (a.handle < b.handle ? -1 : a.handle > b.handle ? 1 : 0));
  return plants;
}
