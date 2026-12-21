import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { request } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadPhotos, photoMap } from "../content/photos";
import { loadPlants } from "../content/plants";
import type { Roots } from "./assign";
import { createUploader, route } from "./server";

let dir: string;
let roots: Roots;

const INDEX = `---
handle: fern
title: "Fern"
carousel: [] # newest last
watering: weekly
---
Body stays.
`;

async function put(file: string, text: string) {
  await mkdir(dirname(join(dir, file)), { recursive: true });
  await writeFile(join(dir, file), text);
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "uploader-"));
  roots = {
    contentRoot: join(dir, "content"),
    mediaDir: join(dir, "media"),
    statePath: join(dir, ".sync", "state.json"),
  };
  for (const [handle, type] of [
    ["f2", "camerabody"],
    ["nikkor", "lens"],
    ["gold", "filmstock"],
    ["full", "filmformat"],
  ]) {
    await put(
      `content/gear/${handle}.md`,
      `---\nhandle: ${handle}\ntype: ${type}\ndisplay_name: ${handle}\ndate: 2025-01-01\n${handle === "nikkor" ? "mount: Nikon F\n" : ""}---\n`,
    );
  }
  await put("content/plants/fern/index.md", INDEX);
  await mkdir(join(dir, "media", "ready"), { recursive: true });
  await mkdir(join(dir, "media", "done"), { recursive: true });
  const image = sharp({ create: { width: 960, height: 640, channels: 3, background: "#369" } });
  for (const name of ["a", "b", "c"]) {
    await image
      .clone()
      .webp()
      .toFile(join(dir, "media", "ready", `${name}.webp`));
  }
  await image
    .clone()
    .jpeg()
    .toFile(join(dir, "media", "done", "a.JPG"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const get = async (url: string) => {
  const reply = await route("GET", url, "", roots);
  return { status: reply.status, data: JSON.parse(String(reply.body)) };
};

const post = async (body: unknown) => {
  const reply = await route("POST", "/api/assign", JSON.stringify(body), roots);
  return { status: reply.status, data: JSON.parse(String(reply.body)) };
};

const photography = {
  files: [{ file: "a.webp", alt: 'Fog: "ridge" #1' }, { file: "b.webp" }, { file: "c.webp" }],
  kind: "photography",
  date: "2025-08-22",
  camera: "f2",
  lens: "nikkor",
  film: "gold",
  format: "full",
};

const plant = { kind: "plant", date: "2025-08-24", plant: "fern" };

const photos = () => loadPhotos(roots.contentRoot);
const plants = () => loadPlants(photoMap(photos()), roots.contentRoot);

describe("GET /api/inbox and /api/options", () => {
  it("lists ready files with sizes (no EXIF: the photos are film scans)", async () => {
    expect((await get("/api/inbox")).data.files).toEqual([
      { file: "a.webp", width: 960, height: 640 },
      { file: "b.webp", width: 960, height: 640 },
      { file: "c.webp", width: 960, height: 640 },
    ]);
  });

  it("leaves out assigned files", async () => {
    await post({ ...photography, files: [{ file: "b.webp" }] });
    const files = (await get("/api/inbox")).data.files;
    expect(files.map((f: { file: string }) => f.file)).toEqual(["a.webp", "c.webp"]);
  });

  it("returns plants, journal dates and gear by type", async () => {
    await put(
      "content/plants/fern/journal/2025-01-02.md",
      "---\ndate: 2025-01-02\ntitle: T\n---\n",
    );
    expect((await get("/api/options")).data).toEqual({
      plants: [{ handle: "fern", journalDates: ["2025-01-02"] }],
      gear: {
        camerabody: [{ handle: "f2", name: expect.any(String) }],
        lens: [{ handle: "nikkor", name: "nikkor", mount: "Nikon F" }],
        filmstock: [{ handle: "gold", name: expect.any(String) }],
        filmformat: [{ handle: "full", name: expect.any(String) }],
      },
      groups: {
        camerabody: [{ label: "Other", options: [{ handle: "f2", name: "f2" }] }],
        lens: {
          default: [{ label: "Nikon F", options: [{ handle: "nikkor", name: "nikkor", mount: "Nikon F" }] }],
          byMount: {},
        },
        cameraMounts: {},
      },
      exposure: {
        aperture: expect.arrayContaining(["f/1.4", "f/32"]),
        shutter: expect.arrayContaining(["1/8000", "8s"]),
      },
    });
  });

  it("checks one typed exposure value", async () => {
    const ok = await get("/api/exposure?field=aperture&value=2.8");
    expect(ok.data).toEqual({ value: "f/2.8" });
    const bad = await get("/api/exposure?field=shutter&value=B");
    expect(bad.status).toBe(400);
    expect(bad.data.errors).toEqual(["shutter must look like 1/125 or 2s"]);
    expect((await get("/api/exposure?field=iso&value=1")).status).toBe(400);
  });
});

describe("GET /api/gallery", () => {
  it("lists photos with usage and filters by query", async () => {
    await post({ ...photography, files: [{ file: "a.webp", alt: "x" }, { file: "b.webp" }] });
    await post({ ...plant, files: [{ file: "c.webp" }], plant: "fern", placement: "carousel" });
    const all = (await get("/api/gallery")).data;
    expect(all.total).toBe(3);
    expect(all.photos[0].file).toMatch(/photos\/2025\/photo-2025-08-22-001\.md$/);
    expect(all.plants).toEqual(["fern"]);
    const carousel = (await get("/api/gallery?usage=plant-carousel")).data.photos;
    expect(carousel.map((p: { plants: string[] }) => p.plants)).toEqual([["fern"]]);
    expect((await get("/api/gallery?usage=unused")).data.photos).toHaveLength(2);
    expect((await get("/api/gallery?gear=f2&q=-002")).data.photos).toHaveLength(1);
    expect((await get("/api/gallery?from=2025-08-23")).data.photos).toHaveLength(1);
  });
});

describe("gallery image URLs", () => {
  it("shows the local thumbnail until pushed, then the Shopify Files URL", async () => {
    await post({ ...photography, files: [{ file: "a.webp" }, { file: "b.webp" }] });
    const url = "https://cdn.shopify.com/s/files/1/x/files/photo-2025-08-22-002.webp?v=1";
    await put(
      ".sync/state.json",
      JSON.stringify({
        version: 1,
        entities: {
          "photo:photo-2025-08-22-002": { gid: "gid://shopify/Metaobject/1", localHash: "", remoteHash: "", file: { id: "gid://shopify/MediaImage/1", url } },
        },
      }),
    );
    const photos = (await get("/api/gallery")).data.photos as { handle: string; source: string; image: string }[];
    const byHandle = Object.fromEntries(photos.map((p) => [p.handle, p]));
    expect(byHandle["photo-2025-08-22-001"].image).toBe("/media/thumbs/a.webp");
    expect(byHandle["photo-2025-08-22-002"].image).toBe(url);
    // push never rewrites source
    expect(byHandle["photo-2025-08-22-002"].source).toBe("media/ready/b.webp");
  });
});

describe("POST /api/gallery/edit", () => {
  const edit = async (body: unknown) => {
    const reply = await route("POST", "/api/gallery/edit", JSON.stringify(body), roots);
    return { status: reply.status, data: JSON.parse(String(reply.body)) };
  };
  const file = (handle: string) =>
    readFile(join(roots.contentRoot, "photos", handle.slice(6, 10), `${handle}.md`), "utf8");
  const A = "photo-2025-08-22-001";
  const B = "photo-2025-08-22-002";
  const C = "photo-2025-08-24-001";

  beforeEach(async () => {
    await post({ ...photography, files: [{ file: "a.webp" }, { file: "b.webp" }] });
    await post({ ...plant, files: [{ file: "c.webp" }], plant: "fern", placement: "carousel" });
  });

  it("sets, normalizes and clears aperture and shutter, and rejects bad values", async () => {
    const before = await file(A);
    const set = await edit({
      changes: [{ handle: A, patch: { aperture: "2.8", shutter: "1/125s" } }],
    });
    expect(set.status).toBe(200);
    expect(set.data.photos[0]).toMatchObject({ aperture: "f/2.8", shutter: "1/125" });
    expect(await file(A)).toBe(before.replace(/---\n$/, "aperture: f/2.8\nshutter: 1/125\n---\n"));
    const bad = await edit({ changes: [{ handle: A, patch: { aperture: "f/x" } }] });
    expect(bad.status).toBe(400);
    expect(bad.data.errors).toEqual([`${A}: aperture: aperture must look like f/2.8`]);
    const cleared = await edit({ changes: [{ handle: A, patch: { aperture: "", shutter: "" } }] });
    expect(cleared.status).toBe(200);
    expect(await file(A)).toBe(before);
  });

  it("edits alt and shared gear, leaving other bytes and skipping the wrong kind", async () => {
    const before = await file(A);
    const { status, data } = await edit({
      changes: [
        { handle: A, patch: { alt: 'A "quoted": alt', film: "gold" } },
        { handle: B, patch: { alt: "", camera: "f2" } },
        { handle: C, patch: { camera: "f2", alt: "leaf" } },
      ],
    });
    expect(status).toBe(200);
    expect(data.skipped).toEqual([{ handle: C, fields: ["camera"] }]);
    expect(data.photos.map((p: { alt: string }) => p.alt)).toEqual(['A "quoted": alt', "", "leaf"]);
    const after = await file(A);
    expect(after).toBe(before.replace('alt: ""', `alt: 'A "quoted": alt'`));
    expect(await file(C)).toContain("alt: leaf");
    expect(await file(C)).not.toContain("camera");
    expect(loadPhotos(roots.contentRoot).find((p) => p.handle === A)?.alt).toBe('A "quoted": alt');
  });

  it("changes the plant of a plant photo", async () => {
    await put("content/plants/ivy/index.md", INDEX.replace("fern", "ivy"));
    const { status } = await edit({ changes: [{ handle: C, patch: { plant: "ivy" } }] });
    expect(status).toBe(200);
    expect(await file(C)).toContain("plant: ivy");
  });

  it("rejects bad requests and writes nothing", async () => {
    const before = await file(A);
    for (const changes of [
      [{ handle: A, patch: { alt: "x" } }, { handle: B, patch: { camera: "nope" } }],
      [{ handle: A, patch: { date: "2025-01-01" } }],
      [{ handle: "photo-2025-08-22-099", patch: { alt: "x" } }],
      [{ handle: "../../x", patch: { alt: "x" } }],
    ]) {
      expect((await edit({ changes })).status).toBe(400);
    }
    expect(await file(A)).toBe(before);
    expect((await route("POST", "/api/gallery/edit", "{", roots)).status).toBe(400);
  });
});

describe("POST /api/assign", () => {
  it("writes three photography files with consecutive handles that parse", async () => {
    const { status, data } = await post(photography);
    expect(status).toBe(200);
    const handles = ["001", "002", "003"].map((n) => `photo-2025-08-22-${n}`);
    expect(data.handles).toEqual(handles);
    expect(data.written).toEqual(
      handles.map((h) => join(roots.contentRoot, "photos/2025", `${h}.md`)),
    );
    expect(photos()[0]).toEqual({
      handle: handles[0],
      kind: "photography",
      date: "2025-08-22",
      source: "media/ready/a.webp",
      alt: 'Fog: "ridge" #1',
      camera: "f2",
      lens: "nikkor",
      film: "gold",
      format: "full",
    });
    expect(photos()).toHaveLength(3);
  });

  it("stores typed aperture and shutter per photo, in the schema format", async () => {
    const { status } = await post({
      ...photography,
      files: [
        { file: "a.webp", aperture: "f/2.8", shutter: "125" },
        { file: "b.webp", aperture: "5.6" },
        { file: "c.webp" },
      ],
    });
    expect(status).toBe(200);
    expect(photos().map((p) => [p.aperture, p.shutter])).toEqual([
      ["f/2.8", "1/125"],
      ["f/5.6", undefined],
      [undefined, undefined],
    ]);
  });

  it("rejects an invalid aperture or shutter and writes nothing", async () => {
    const { status, data } = await post({
      ...photography,
      files: [{ file: "a.webp", aperture: "wide" }, { file: "b.webp", shutter: "B" }],
    });
    expect(status).toBe(400);
    expect(data.errors).toEqual([
      "a.webp: aperture: aperture must look like f/2.8",
      "b.webp: shutter: shutter must look like 1/125 or 2s",
    ]);
    expect(photos()).toHaveLength(0);
  });

  it("gives each photo its own alt", async () => {
    const { status } = await post({
      ...photography,
      files: [
        { file: "a.webp", alt: "first" },
        { file: "b.webp", alt: "second" },
        { file: "c.webp" },
      ],
    });
    expect(status).toBe(200);
    expect(photos().map((p) => p.alt)).toEqual(["first", "second", ""]);
  });

  it.each([
    ["a missing format", { format: undefined }, "a.webp: format: required"],
    ["an unknown gear handle", { lens: "nope" }, 'a.webp: lens: unknown lens "nope"'],
    ["a gear handle of the wrong type", { camera: "gold" }, 'camera: unknown camerabody "gold"'],
    [
      "one bad file",
      { files: [{ file: "a.webp" }, { file: "../x.webp" }] },
      "../x.webp: not a file in media/ready",
    ],
    [
      "a repeated file",
      { files: [{ file: "a.webp" }, { file: "a.webp" }] },
      "a.webp: listed twice",
    ],
    ["a bad date", { date: "2025-02-30" }, "date: is not a real date"],
  ])("returns 400 and writes nothing for %s", async (_name, change, message) => {
    const { status, data } = await post({ ...photography, ...change });
    expect(status).toBe(400);
    expect(data.errors.join("\n")).toContain(message);
    expect(photos()).toEqual([]);
  });

  it("rejects a file that is already assigned", async () => {
    await post(photography);
    const { status, data } = await post(photography);
    expect(status).toBe(400);
    expect(data.errors).toContain("a.webp: already assigned");
    expect(photos()).toHaveLength(3);
  });

  it("appends to the carousel and keeps the rest of the file", async () => {
    const { status, data } = await post({
      ...plant,
      files: [{ file: "a.webp" }, { file: "b.webp" }],
      placement: "carousel",
    });
    expect(status).toBe(200);
    expect(plants()[0].carousel).toEqual(data.handles);
    expect(await readFile(join(dir, "content/plants/fern/index.md"), "utf8")).toBe(
      INDEX.replace("[]", `[${data.handles.join(", ")}]`),
    );
  });

  it("creates a journal entry, then appends to it", async () => {
    const journal = { ...plant, placement: "journal", entryDate: "2025-08-24" };
    await post({ ...journal, files: [{ file: "a.webp" }], title: "New: growth" });
    await post({ ...journal, files: [{ file: "b.webp" }] });
    expect(plants()[0].journal).toMatchObject([
      {
        date: "2025-08-24",
        title: "New: growth",
        photos: ["photo-2025-08-24-001", "photo-2025-08-24-002"],
      },
    ]);
  });

  it("appends to a suffixed entry when it is the only one for that date", async () => {
    await put(
      "content/plants/fern/journal/2025-08-24-2.md",
      "---\ndate: 2025-08-24\ntitle: T\n---\nText\n",
    );
    await post({
      ...plant,
      files: [{ file: "a.webp" }],
      placement: "journal",
      entryDate: "2025-08-24",
    });
    expect(await readdir(join(dir, "content/plants/fern/journal"))).toEqual(["2025-08-24-2.md"]);
    expect(plants()[0].journal[0]).toMatchObject({
      photos: ["photo-2025-08-24-001"],
      body: "Text\n",
    });
  });

  it.each([
    ["an unknown plant", { plant: "nope", placement: "carousel" }, 'unknown plant "nope"'],
    ["a journal without entryDate", { placement: "journal" }, "entryDate: required"],
    ["gear on a plant photo", { placement: "carousel", camera: "f2" }, "camera"],
  ])("returns 400 for %s", async (_name, change, message) => {
    const { status, data } = await post({ ...plant, files: [{ file: "a.webp" }], ...change });
    expect(status).toBe(400);
    expect(data.errors.join("\n")).toContain(message);
    expect(photos()).toEqual([]);
  });

  it("returns 400 for invalid JSON", async () => {
    expect((await route("POST", "/api/assign", "{", roots)).status).toBe(400);
  });
});

describe("thumbnails and index", () => {
  it("makes a cached thumbnail with long edge 480", async () => {
    const reply = await route("GET", "/media/thumbs/a.webp", "", roots);
    expect(reply.status).toBe(200);
    expect(await sharp(reply.body as Buffer).metadata()).toMatchObject({ width: 480, height: 320 });
    expect(await readdir(join(dir, "media", "thumbs"))).toEqual(["a.webp"]);
  });

  it.each([
    "../done/a.JPG",
    "..%2Fready%2Fa.webp",
    "%2Fetc%2Fpasswd",
    "%2E%2E/ready/a.webp",
    "..%5Ca.webp",
    "%E0%A4%A",
    "missing.webp",
  ])("rejects %s", async (name) => {
    const reply = await route("GET", `/media/thumbs/${name}`, "", roots);
    expect([400, 404]).toContain(reply.status);
  });

  it("serves the uploader page at /", async () => {
    const reply = await route("GET", "/", "", roots);
    expect(reply.status).toBe(200);
    expect(reply.type).toContain("text/html");
    expect(String(reply.body)).toContain("/api/assign");
  });
});

describe("listener", () => {
  it("refuses a foreign Host and a non-JSON POST", async () => {
    const server = createUploader(roots);
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const { port } = server.address() as AddressInfo;
    const status = (method: string, headers: Record<string, string>) =>
      new Promise<number>((done, reject) => {
        request({ host: "127.0.0.1", port, method, path: "/api/assign", headers }, (res) => {
          res.resume();
          done(res.statusCode!);
        })
          .on("error", reject)
          .end(method === "POST" ? "{}" : undefined);
      });
    try {
      expect(await status("GET", { host: "evil.example" })).toBe(403);
      expect(await status("POST", { "content-type": "text/plain" })).toBe(415);
      expect(await status("POST", { "content-type": "application/json" })).toBe(400);
    } finally {
      server.close();
    }
  });
});

describe("push routes", () => {
  const service = {
    preview: async () => ({ status: 200, body: { stage: "preview", canApply: true } }),
    apply: async () => ({ status: 409, body: { errors: ["A push is already running."] } }),
  };

  it("routes preview and apply to the push service", async () => {
    const preview = await route("POST", "/api/push/preview", "{}", roots, service);
    expect(JSON.parse(String(preview.body))).toEqual({ stage: "preview", canApply: true });
    const apply = await route("POST", "/api/push/apply", "{}", roots, service);
    expect(apply.status).toBe(409);
  });

  it("has no GET push route", async () => {
    expect((await route("GET", "/api/push/apply", "", roots, service)).status).toBe(404);
  });
});

describe("theme bootstrap in the page", () => {
  it("injects the theme script into the page head", async () => {
    const reply = await route("GET", "/", "", roots);
    const html = String(reply.body);
    expect(html).toContain("window.uploaderTheme");
    expect(html).not.toContain("<!--THEME_BOOTSTRAP-->");
    expect(html).toContain('id="tabSettings"');
    expect(html).not.toMatch(/transit/i);
  });
});
