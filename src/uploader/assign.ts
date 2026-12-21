import { existsSync, lstatSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { stringify } from "yaml";
import { z } from "zod";
import { loadGear } from "../content/gear";
import { nextPhotoHandle } from "../content/photoHandle";
import { loadPhotos, photoMap } from "../content/photos";
import { loadPlants } from "../content/plants";
import { dateSchema, handleSchema } from "../content/shared";
import { appendToList } from "./appendToList";
import { normalizeAperture, normalizeShutter } from "./exposure";

export type Roots = {
  contentRoot: string;
  mediaDir: string;
  /** Sync state, for the gallery's image URLs. Default: .sync/state.json */
  statePath?: string;
};

export type AssignResult = { written: string[]; handles: string[] };

export class AssignError extends Error {
  constructor(readonly errors: string[]) {
    super(errors.join("\n"));
  }
}

/** A file directly inside media/ready: no folders, no dot files. */
export function isReadyName(name: string): boolean {
  return /^[^./\\\0][^/\\\0]*\.webp$/.test(name);
}

export function isReadyFile(mediaDir: string, name: string): boolean {
  if (!isReadyName(name)) return false;
  const full = path.join(mediaDir, "ready", name);
  return existsSync(full) && lstatSync(full).isFile();
}

/** The `source:` value a photo file gets, and how "assigned" is detected. */
export const sourceOf = (name: string): string => `media/ready/${name}`;

const common = {
  files: z
    .array(z.strictObject({
        file: z.string(),
        alt: z.string().default(""),
        aperture: z.string().default(""),
        shutter: z.string().default(""),
      }))
    .min(1, "select at least one file"),
  date: dateSchema,
};

const bodySchema = z.discriminatedUnion("kind", [
  z.strictObject({
    ...common,
    kind: z.literal("photography"),
    camera: handleSchema,
    lens: handleSchema,
    film: handleSchema,
    format: handleSchema,
  }),
  z.strictObject({
    ...common,
    kind: z.literal("plant"),
    plant: handleSchema,
    placement: z.enum(["carousel", "journal"]),
    entryDate: dateSchema.optional(),
    title: z.string().min(1).optional(),
  }),
]);

const GEAR_FIELDS = [
  ["camera", "camerabody"],
  ["lens", "lens"],
  ["film", "filmstock"],
  ["format", "filmformat"],
] as const;

/** One message per file for each problem with the batch as a whole. */
function forEachFile(files: string[], problems: string[]): string[] {
  if (files.length === 0) return problems;
  return files.flatMap((file) => problems.map((problem) => `${file}: ${problem}`));
}

type Change = { file: string; text: string; previous?: string };

/** Writes all changes, or puts everything back if one of them fails. */
function writeAll(root: string, changes: Change[]): void {
  const done: Change[] = [];
  try {
    for (const change of changes) {
      const full = path.join(root, change.file);
      mkdirSync(path.dirname(full), { recursive: true });
      writeFileSync(full, change.text, { flag: change.previous === undefined ? "wx" : "w" });
      done.push(change);
    }
  } catch (err) {
    for (const change of done) {
      const full = path.join(root, change.file);
      if (change.previous === undefined) unlinkSync(full);
      else writeFileSync(full, change.previous);
    }
    throw err;
  }
}

/**
 * Validates the whole batch, then writes the photo files (and the plant's
 * carousel or journal entry). Synchronous on purpose: two requests cannot
 * interleave and get the same handle.
 */
export function assign(input: unknown, { contentRoot, mediaDir }: Roots): AssignResult {
  const rawFiles = (input as { files?: unknown } | null)?.files;
  const named = Array.isArray(rawFiles)
    ? rawFiles
        .filter(
          (f) =>
            f !== null &&
            typeof f === "object" &&
            typeof (f as { file?: unknown }).file === "string",
        )
        .map((f) => (f as { file: string }).file)
    : [];

  const parsed = bodySchema.safeParse(input);
  if (!parsed.success) {
    throw new AssignError(
      forEachFile(
        named,
        parsed.error.issues.map((i) => {
          const message = i.message.endsWith("received undefined") ? "required" : i.message;
          return `${i.path.join(".") || "body"}: ${message}`;
        }),
      ),
    );
  }
  const body = parsed.data;
  const fileNames = body.files.map((entry) => entry.file);

  const photos = loadPhotos(contentRoot);
  const assigned = new Set(photos.map((p) => p.source));
  const errors: string[] = [];

  body.files.forEach(({ file }, index) => {
    if (body.files.findIndex((entry) => entry.file === file) !== index)
      errors.push(`${file}: listed twice`);
    else if (!isReadyFile(mediaDir, file)) errors.push(`${file}: not a file in media/ready`);
    else if (assigned.has(sourceOf(file))) errors.push(`${file}: already assigned`);
  });

  // Typed camera settings, per photo; stored in the schema's format.
  const exposure = new Map<string, { aperture?: string; shutter?: string }>();
  for (const entry of body.files) {
    const a = normalizeAperture(entry.aperture);
    const s = normalizeShutter(entry.shutter);
    if (!a.ok) errors.push(`${entry.file}: aperture: ${a.error}`);
    if (!s.ok) errors.push(`${entry.file}: shutter: ${s.error}`);
    if (a.ok && s.ok) exposure.set(entry.file, { aperture: a.value, shutter: s.value });
  }

  const shared: string[] = [];
  let plantPlacement: { file: string; key: "carousel" | "photos"; previous?: string } | undefined;

  if (body.kind === "photography") {
    const gear = loadGear(photoMap(photos), contentRoot);
    for (const [field, type] of GEAR_FIELDS) {
      if (!gear.some((g) => g.handle === body[field] && g.type === type)) {
        shared.push(`${field}: unknown ${type} "${body[field]}"`);
      }
    }
  } else {
    const plant = loadPlants(photoMap(photos), contentRoot).find((p) => p.handle === body.plant);
    if (!plant) shared.push(`plant: unknown plant "${body.plant}"`);
    if (body.placement === "journal" && !body.entryDate) {
      shared.push("entryDate: required for a journal placement");
    }
    if (plant && shared.length === 0) {
      let file = `plants/${plant.handle}/index.md`;
      if (body.placement === "journal") {
        // <date>.md first, else the earliest <date>-<n>.md, else a new <date>.md.
        const base = `${plant.handle}-${body.entryDate}`;
        const entries = plant.journal.filter((e) => e.date === body.entryDate);
        const entry = entries.find((e) => e.handle === base) ?? entries.at(-1);
        const stem = entry ? entry.handle.slice(plant.handle.length + 1) : body.entryDate;
        file = `plants/${plant.handle}/journal/${stem}.md`;
      }
      const full = path.join(contentRoot, file);
      plantPlacement = {
        file,
        key: body.placement === "carousel" ? "carousel" : "photos",
        previous: existsSync(full) ? readFileSync(full, "utf8") : undefined,
      };
    }
  }

  errors.push(...forEachFile(fileNames, shared));
  if (errors.length > 0) throw new AssignError(errors);

  const used = new Set(photos.map((p) => p.handle));
  const handles: string[] = [];
  const changes: Change[] = body.files.map((entry) => {
    const handle = nextPhotoHandle(body.date, used);
    used.add(handle);
    handles.push(handle);
    const fields =
      body.kind === "photography"
        ? { camera: body.camera, lens: body.lens, film: body.film, format: body.format }
        : { plant: body.plant };
    const frontmatter = stringify(
      {
        handle,
        kind: body.kind,
        date: body.date,
        source: sourceOf(entry.file),
        alt: entry.alt,
        ...fields,
        ...exposure.get(entry.file),
      },
      { lineWidth: 0 },
    );
    return {
      file: `photos/${body.date.slice(0, 4)}/${handle}.md`,
      text: `---\n${frontmatter}---\n`,
    };
  });

  if (body.kind === "plant" && plantPlacement) {
    const { file, key, previous } = plantPlacement;
    let text: string;
    if (previous === undefined) {
      const title = stringify(body.title ?? body.entryDate, { lineWidth: 0 });
      text = `---\ndate: ${body.entryDate}\ntitle: ${title}photos: [${handles.join(", ")}]\n---\n`;
    } else {
      try {
        text = appendToList(previous, key, handles);
      } catch (err) {
        throw new AssignError(forEachFile(fileNames, [`${file}: ${(err as Error).message}`]));
      }
    }
    changes.push({ file, text, previous });
  }

  writeAll(contentRoot, changes);
  return { written: changes.map((c) => path.join(contentRoot, c.file)), handles };
}
