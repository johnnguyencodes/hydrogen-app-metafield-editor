import { existsSync } from "node:fs";
import { mkdir, readdir, rename, unlink } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

export type PrepareResult =
  | {
      ok: true;
      source: string;
      output: string;
      width: number;
      height: number;
    }
  | { ok: false; source: string; error: string };

const SUPPORTED_EXTENSIONS = new Set([".jpg", ".jpeg", ".tif", ".tiff"]);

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
        `converted ${source} -> ${outputPath} (${info.size} bytes)`
      );
      results.push({
        ok: true,
        source,
        output: outputPath,
        width: info.width,
        height: info.height,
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