import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { prepareInbox, type PrepareResult } from "./prepare";

let mediaDir: string;
let logs: string[];

beforeEach(async () => {
  mediaDir = await mkdtemp(join(tmpdir(), "prepare-"));
  logs = [];
  await mkdir(join(mediaDir, "inbox"), { recursive: true });
});

afterEach(async () => {
  await rm(mediaDir, { recursive: true, force: true });
});

function inboxPath(name: string): string {
  return join(mediaDir, "inbox", name);
}

function readyPath(name: string): string {
  return join(mediaDir, "ready", name);
}

function ok(result: PrepareResult) {
  if (!result.ok) throw new Error(`expected ok result, got error: ${result.error}`);
  return result;
}

async function listFiles(dir: string): Promise<string[]> {
  return (await readdir(dir)).sort();
}

describe("prepareInbox", () => {
  it("converts a small jpg with EXIF, returns exif suggestions and moves the original to done", async () => {
    await sharp({ create: { width: 64, height: 64, channels: 3, background: "#c86432" } })
      .withExif({
        IFD0: { Make: "Nikon", Model: "Z6" },
        IFD2: {
          DateTimeOriginal: "2025:08:22 14:30:00",
          FNumber: "28/10",
          ExposureTime: "1/250",
          ISOSpeedRatings: "400",
          LensModel: "Test 50mm",
        },
      })
      .jpeg()
      .toFile(inboxPath("sunset.jpg"));

    const results = await prepareInbox({ mediaDir, log: (line) => logs.push(line) });

    expect(results).toHaveLength(1);
    const result = ok(results[0]!);
    expect(result.source).toBe(inboxPath("sunset.jpg"));
    expect(result.output).toBe(readyPath("sunset.webp"));
    expect(result.width).toBe(64);
    expect(result.height).toBe(64);
    expect(result.exif).toEqual({
      dateTaken: "2025-08-22",
      make: "Nikon",
      model: "Z6",
      lens: "Test 50mm",
      iso: 400,
      fNumber: 2.8,
      exposureTime: 0.004,
    });

    const outputMeta = await sharp(result.output).metadata();
    expect(outputMeta.format).toBe("webp");
    expect(outputMeta.width).toBe(64);
    expect(outputMeta.height).toBe(64);

    expect(await listFiles(join(mediaDir, "inbox"))).toEqual([]);
    expect(await listFiles(join(mediaDir, "ready"))).toEqual(["sunset.webp"]);
    expect(await listFiles(join(mediaDir, "done"))).toEqual(["sunset.jpg"]);
    expect(logs.some((line) => line.includes(readyPath("sunset.webp")))).toBe(true);
  });

  it("converts a small tiff without EXIF", async () => {
    await sharp({ create: { width: 32, height: 16, channels: 3, background: "#204060" } })
      .tiff()
      .toFile(inboxPath("scan.tif"));

    const results = await prepareInbox({ mediaDir, log: (line) => logs.push(line) });

    expect(results).toHaveLength(1);
    const result = ok(results[0]!);
    expect(result.output).toBe(readyPath("scan.webp"));
    expect(result.width).toBe(32);
    expect(result.height).toBe(16);
    expect(result.exif).toEqual({});

    expect(await listFiles(join(mediaDir, "inbox"))).toEqual([]);
    expect(await listFiles(join(mediaDir, "ready"))).toEqual(["scan.webp"]);
    expect(await listFiles(join(mediaDir, "done"))).toEqual(["scan.tif"]);
  });

  it("resizes a 5000x3000 jpg to long edge 4096 and does not upscale a small one", async () => {
    await sharp({ create: { width: 5000, height: 3000, channels: 3, background: "#808080" } })
      .jpeg()
      .toFile(inboxPath("big.jpg"));
    await sharp({ create: { width: 64, height: 64, channels: 3, background: "#808080" } })
      .jpeg()
      .toFile(inboxPath("small.jpg"));

    const results = await prepareInbox({ mediaDir, log: (line) => logs.push(line) });
    expect(results).toHaveLength(2);

    const big = ok(results.find((r) => r.source === inboxPath("big.jpg"))!);
    expect(big.width).toBe(4096);
    expect(big.height).toBe(2458);

    const small = ok(results.find((r) => r.source === inboxPath("small.jpg"))!);
    expect(small.width).toBe(64);
    expect(small.height).toBe(64);
  });

  it("applies EXIF orientation so an orientation-6 jpg comes out swapped", async () => {
    await sharp({ create: { width: 100, height: 50, channels: 3, background: "#102030" } })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toFile(inboxPath("rotated.jpg"));

    const results = await prepareInbox({ mediaDir, log: (line) => logs.push(line) });

    expect(results).toHaveLength(1);
    const result = ok(results[0]!);
    expect(result.width).toBe(50);
    expect(result.height).toBe(100);

    const outputMeta = await sharp(result.output).metadata();
    expect(outputMeta.width).toBe(50);
    expect(outputMeta.height).toBe(100);
  });

  it("skips a png with a log line and leaves it in inbox", async () => {
    await sharp({ create: { width: 16, height: 16, channels: 3, background: "#ffffff" } })
      .png()
      .toFile(inboxPath("note.png"));

    const results = await prepareInbox({ mediaDir, log: (line) => logs.push(line) });

    expect(results).toEqual([]);
    expect(await listFiles(join(mediaDir, "inbox"))).toEqual(["note.png"]);
    expect(await listFiles(join(mediaDir, "ready"))).toEqual([]);
    expect(logs).toContain("skipped note.png: only JPEG and TIFF are supported");
  });

  it("reports a corrupt jpg as ok:false, keeps it in inbox and leaves nothing in ready", async () => {
    await writeFile(inboxPath("broken.jpg"), "this is not a jpeg at all");

    const results = await prepareInbox({ mediaDir, log: (line) => logs.push(line) });

    expect(results).toHaveLength(1);
    const failure = results[0]!;
    expect(failure.ok).toBe(false);
    if (failure.ok) throw new Error("expected failure");
    expect(failure.source).toBe(inboxPath("broken.jpg"));
    expect(typeof failure.error).toBe("string");
    expect(failure.error.length).toBeGreaterThan(0);

    expect(await listFiles(join(mediaDir, "inbox"))).toEqual(["broken.jpg"]);
    expect(await listFiles(join(mediaDir, "ready"))).toEqual([]);
    expect(await listFiles(join(mediaDir, "done"))).toEqual([]);
  });

  it("never overwrites an existing ready output and keeps the original in inbox", async () => {
    await mkdir(join(mediaDir, "ready"), { recursive: true });
    await writeFile(readyPath("sunset.webp"), "sentinel content");
    await sharp({ create: { width: 64, height: 64, channels: 3, background: "#c86432" } })
      .jpeg()
      .toFile(inboxPath("sunset.jpg"));

    const results = await prepareInbox({ mediaDir, log: (line) => logs.push(line) });

    expect(results).toHaveLength(1);
    const failure = results[0]!;
    expect(failure.ok).toBe(false);
    if (failure.ok) throw new Error("expected failure");
    expect(failure.error).toContain("sunset.webp");

    expect(await readFile(readyPath("sunset.webp"), "utf8")).toBe("sentinel content");
    expect(await listFiles(join(mediaDir, "inbox"))).toEqual(["sunset.jpg"]);
    expect(await listFiles(join(mediaDir, "done"))).toEqual([]);
  });

  it("accepts upper-case extensions and never overwrites an original in done/", async () => {
    await mkdir(join(mediaDir, "done"), { recursive: true });
    await writeFile(join(mediaDir, "done", "OLD.JPG"), "earlier original");
    for (const name of ["NEW.JPEG", "OLD.JPG"]) {
      await sharp({ create: { width: 8, height: 8, channels: 3, background: "#000000" } })
        .jpeg()
        .toFile(inboxPath(name));
    }

    const results = await prepareInbox({ mediaDir, log: (line) => logs.push(line) });

    expect(results.map((r) => r.ok)).toEqual([true, false]);
    expect(await listFiles(join(mediaDir, "ready"))).toEqual(["NEW.webp"]);
    expect(await listFiles(join(mediaDir, "inbox"))).toEqual(["OLD.JPG"]);
    expect(await readFile(join(mediaDir, "done", "OLD.JPG"), "utf8")).toBe("earlier original");
  });
});
