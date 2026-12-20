import { existsSync } from "node:fs";
import { mkdir, readdir, rename, unlink } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import exifr from "exifr";
import sharp from "sharp";

export type ExifSuggestions = {
  dateTaken?: string;
  make?: string;
  model?: string;
  lens?: string;
  iso?: number;
  fNumber?: number;
  exposureTime?: number;
};

export type PrepareResult =
  | {
      ok: true;
      source: string;
      output: string;
      width: number;
      height: number;
      exif: ExifSuggestions;
    }
  | { ok: false; source: string; error: string };

const SUPPORTED_EXTENSIONS = new Set([".jpg", ".jpeg", ".tif", ".tiff"]);

function toNumber(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value === "string") {
    const n = Number(value);
    return value.trim() !== "" && Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

function firstNumber(value: unknown): number | undefined {
  const values = Array.isArray(value) ? value : [value];
  for (const entry of values) {
    const n = toNumber(entry);
    if (n !== undefined) return n;
  }
  return undefined;
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

export async function readExifSuggestions(path: string): Promise<ExifSuggestions> {
  try {
    const raw = await exifr.parse(path, { reviveValues: false });
    if (!raw || typeof raw !== "object") return {};
    const rec = raw as Record<string, unknown>;
    const suggestions: ExifSuggestions = {};

    const dateTimeOriginal = rec.DateTimeOriginal;
    if (typeof dateTimeOriginal === "string") {
      const match = /^(\d{4}):(\d{2}):(\d{2})/.exec(dateTimeOriginal);
      if (match) suggestions.dateTaken = `${match[1]}-${match[2]}-${match[3]}`;
    }

    const make = asString(rec.Make);
    if (make !== undefined) suggestions.make = make;
    const model = asString(rec.Model);
    if (model !== undefined) suggestions.model = model;
    const lens = asString(rec.LensModel);
    if (lens !== undefined) suggestions.lens = lens;
    const iso = firstNumber(rec.ISO);
    if (iso !== undefined) suggestions.iso = iso;
    const fNumber = firstNumber(rec.FNumber);
    if (fNumber !== undefined) suggestions.fNumber = fNumber;
    const exposureTime = firstNumber(rec.ExposureTime);
    if (exposureTime !== undefined) suggestions.exposureTime = exposureTime;

    return suggestions;
  } catch {
    return {};
  }
}

export async function prepareInbox(
  opts: { mediaDir?: string; log?: (line: string) => void } = {}
): Promise<PrepareResult[]> {
  const mediaDir = opts.mediaDir ?? "media";
  const log = opts.log ?? console.log;
  const inboxDir = join(mediaDir, "inbox");
  const readyDir = join(mediaDir, "ready");
  const doneDir = join(mediaDir, "done");
  for (const dir of [inboxDir, readyDir, doneDir]) {
    await mkdir(dir, { recursive: true });
  }

  const entries = await readdir(inboxDir, { withFileTypes: true });
  const names = entries
    .filter((entry) => entry.isFile() && !entry.name.startsWith("."))
    .map((entry) => entry.name)
    .sort();

  const results: PrepareResult[] = [];

  for (const name of names) {
    const source = join(inboxDir, name);
    const ext = extname(name).toLowerCase();

    if (!SUPPORTED_EXTENSIONS.has(ext)) {
      log(`skipped ${name}: only JPEG and TIFF are supported`);
      continue;
    }

    const base = name.slice(0, name.length - ext.length);
    const outputName = `${base}.webp`;
    const outputPath = join(readyDir, outputName);
    const donePath = join(doneDir, name);

    if (existsSync(outputPath)) {
      const error = `ready/${outputName} already exists; leaving ${name} in inbox`;
      log(error);
      results.push({ ok: false, source, error });
      continue;
    }
    if (existsSync(donePath)) {
      const error = `done/${name} already exists; leaving ${name} in inbox`;
      log(error);
      results.push({ ok: false, source, error });
      continue;
    }

    const exif = await readExifSuggestions(source);
    const tmpPath = join(readyDir, `${outputName}.${process.pid}.${Date.now()}.tmp`);

    try {
      const info = await sharp(source)
        .rotate()
        .resize({ width: 4096, height: 4096, fit: "inside", withoutEnlargement: true })
        .webp({ quality: 85 })
        .toFile(tmpPath);
      await rename(tmpPath, outputPath);
      await rename(source, donePath);
      log(
        `converted ${source} -> ${outputPath} (${info.size} bytes) exif ${JSON.stringify(exif)}`
      );
      results.push({
        ok: true,
        source,
        output: outputPath,
        width: info.width,
        height: info.height,
        exif,
      });
    } catch (err) {
      await unlink(tmpPath).catch(() => {});
      const error = err instanceof Error ? err.message : String(err);
      log(`failed ${name}: ${error}`);
      results.push({ ok: false, source, error });
    }
  }

  return results;
}

const isDirectRun =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  prepareInbox().then((results) => {
    if (results.length === 0) {
      console.log("nothing to prepare");
    }
    if (results.some((result) => !result.ok)) {
      process.exitCode = 1;
    }
  });
}