import { existsSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { mkdir, rename } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { GEAR_TYPES } from "../../schema/definitions";
import { loadGear, type Gear } from "../content/gear";
import { APERTURE_VALUES, SHUTTER_VALUES, normalizeAperture, normalizeShutter } from "./exposure";
import { groupGearByMount } from "./gearGroups";
import { loadPhotos, photoMap } from "../content/photos";
import { loadPlants } from "../content/plants";
import { loadPosts } from "../content/posts";
import { DEFAULT_CONTENT_ROOT, listMarkdown } from "../content/shared";
import { readExifSuggestions } from "../media/prepare";
import { buildGalleryIndex } from "./galleryIndex";
import { galleryImageUrl } from "./galleryImage";
import type { SyncState } from "../sync/state";
import { filterGallery } from "./galleryFilter";
import {
  USAGE_TYPES,
  type EditField,
  type GalleryFilter,
  type PhotoChange,
  type PhotoPatch,
  type UsageType,
} from "./galleryTypes";
import { editPhotoFile } from "./photoEdit";
import { EditError, validateEdit } from "./validateEdit";
import { defaultPushService, type PushService } from "./pushService";
import { assign, AssignError, isReadyFile, sourceOf, type Roots } from "./assign";

export const HOST = "127.0.0.1";
export const PORT = Number(process.env.UPLOADER_PORT) || 4321;

const INDEX_HTML = fileURLToPath(new URL("./public/index.html", import.meta.url));
const MAX_BODY = 1024 * 1024;

export type Reply = { status: number; type: string; body: string | Buffer };

const json = (status: number, value: unknown): Reply => ({
  status,
  type: "application/json; charset=utf-8",
  body: JSON.stringify(value),
});

const fail = (status: number, ...errors: string[]): Reply => json(status, { errors });

export async function inbox({ contentRoot, mediaDir }: Roots): Promise<Reply> {
  const readyDir = path.join(mediaDir, "ready");
  const doneDir = path.join(mediaDir, "done");
  const assigned = new Set(loadPhotos(contentRoot).map((p) => p.source));
  const list = (dir: string) => (existsSync(dir) ? readdirSync(dir).sort() : []);
  const originals = list(doneDir).filter((name) => /\.(jpe?g|tiff?)$/i.test(name));

  const files = [];
  for (const file of list(readyDir)) {
    if (!isReadyFile(mediaDir, file) || assigned.has(sourceOf(file))) continue;
    const { width, height } = await sharp(path.join(readyDir, file)).metadata();
    const base = path.parse(file).name;
    const original = originals.find((name) => path.parse(name).name === base);
    const exif = original ? await readExifSuggestions(path.join(doneDir, original)) : {};
    files.push({ file, width, height, exif });
  }
  return json(200, { files });
}

/**
 * Camera and lens dropdown groups, built here so the page stays plain HTML.
 * Lens groups come once per camera mount (that mount's lenses first) plus a default.
 */
function gearGroups(all: Gear[]) {
  const pick = (type: string) =>
    all
      .filter((g) => g.type === type)
      .map((g) => ({ handle: g.handle, name: g.display_name, mount: g.mount }));
  const cameras = pick("camerabody");
  const lenses = pick("lens");
  const byMount: Record<string, ReturnType<typeof groupGearByMount>> = {};
  for (const mount of new Set(cameras.flatMap((c) => (c.mount ? [c.mount] : [])))) {
    byMount[mount] = groupGearByMount(lenses, mount);
  }
  return {
    camerabody: groupGearByMount(cameras),
    lens: { default: groupGearByMount(lenses), byMount },
    cameraMounts: Object.fromEntries(cameras.flatMap((c) => (c.mount ? [[c.handle, c.mount]] : []))),
  };
}

/** The dropdown lists for aperture and shutter, so the page does not repeat them. */
const exposureOptions = () => ({ aperture: APERTURE_VALUES, shutter: SHUTTER_VALUES });

/** Checks one typed value (GET /api/exposure?field=aperture&value=2.8) for inline errors. */
export function checkExposure(query: string): Reply {
  const params = new URLSearchParams(query);
  const field = params.get("field");
  if (field !== "aperture" && field !== "shutter") return fail(400, "field: aperture or shutter");
  const result = (field === "aperture" ? normalizeAperture : normalizeShutter)(params.get("value") ?? "");
  return result.ok ? json(200, { value: result.value ?? "" }) : fail(400, result.error);
}

export function options({ contentRoot }: Roots): Reply {
  const photos = photoMap(loadPhotos(contentRoot));
  const plants = loadPlants(photos, contentRoot).map((plant) => ({
    handle: plant.handle,
    journalDates: [...new Set(plant.journal.map((e) => e.date))],
  }));
  const all = loadGear(photos, contentRoot);
  const gear = Object.fromEntries(
    GEAR_TYPES.map((type) => [
      type,
      all
        .filter((g) => g.type === type)
        .map((g) => ({ handle: g.handle, name: g.display_name, mount: g.mount })),
    ]),
  );
  return json(200, { plants, gear, groups: gearGroups(all), exposure: exposureOptions() });
}

/** The sync state's photo files; none when there is no state file yet. */
function readStateFiles(statePath: string): SyncState["entities"] {
  if (!existsSync(statePath)) return {};
  return (JSON.parse(readFileSync(statePath, "utf8")) as SyncState).entities ?? {};
}

/** Everything the gallery shows, built fresh from content/ and the sync state. */
function galleryData({ contentRoot, statePath = ".sync/state.json" }: Roots) {
  const photos = loadPhotos(contentRoot);
  const map = photoMap(photos);
  const plants = loadPlants(map, contentRoot);
  const gear = loadGear(map, contentRoot);
  const posts = loadPosts(map, contentRoot);
  const files: Record<string, string> = {};
  for (const rel of listMarkdown(contentRoot, "photos", { recursive: true })) {
    files[path.posix.basename(rel, ".md")] = path.join(contentRoot, rel);
  }
  const entities = readStateFiles(statePath);
  const index = buildGalleryIndex({ photos, files, gear, plants, posts }).map((photo) => ({
    ...photo,
    image: galleryImageUrl(photo.source, entities[`photo:${photo.handle}`]?.file),
  }));
  return { gear, plants, index };
}

/** Every photo with its usage, filtered by the query string (read-only). */
export function gallery(query: string, roots: Roots): Reply {
  const params = new URLSearchParams(query);
  const { gear, plants, index: all } = galleryData(roots);

  const allowed = new Set<string>([...USAGE_TYPES, "unused"]);
  const usage = (params.get("usage") ?? "")
    .split(",")
    .filter((v) => allowed.has(v)) as (UsageType | "unused")[];
  const filter: GalleryFilter = {
    usage,
    plant: params.get("plant") ?? undefined,
    gear: params.get("gear") ?? undefined,
    from: params.get("from") ?? undefined,
    to: params.get("to") ?? undefined,
    q: params.get("q") ?? undefined,
  };
  return json(200, {
    total: all.length,
    photos: filterGallery(all, filter),
    plants: plants.map((p) => p.handle),
    gear: gear.map((g) => ({
      handle: g.handle,
      name: g.display_name,
      type: g.type,
    })),
    groups: gearGroups(gear),
    exposure: exposureOptions(),
  });
}

const PLANT_FIELDS: EditField[] = ["plant"];
const GEAR_FIELDS: EditField[] = ["camera", "lens", "film", "format"];

/**
 * Edits photo .md files (alt, gear, plant). Gear only applies to photography
 * photos and plant only to plant photos; other fields are skipped and reported.
 * Writes nothing unless every change is valid. Never pushes.
 */
export function editPhotos(body: string, roots: Roots): Reply {
  const { contentRoot } = roots;
  let input: unknown;
  try {
    input = JSON.parse(body);
  } catch {
    return fail(400, "body is not valid JSON");
  }
  const { gear, plants, index } = galleryData(roots);
  const ofType = (type: string) => gear.filter((g) => g.type === type).map((g) => g.handle);
  let changes: PhotoChange[];
  try {
    changes = validateEdit(input, {
      camera: ofType("camerabody"),
      lens: ofType("lens"),
      film: ofType("filmstock"),
      format: ofType("filmformat"),
      plant: plants.map((p) => p.handle),
    });
  } catch (err) {
    if (err instanceof EditError) return fail(400, ...err.errors);
    throw err;
  }

  const byHandle = new Map(index.map((p) => [p.handle, p]));
  const writes: { file: string; text: string }[] = [];
  const skipped: { handle: string; fields: string[] }[] = [];
  const errors: string[] = [];
  for (const { handle, patch } of changes) {
    const photo = byHandle.get(handle);
    if (!photo || !photo.file) {
      errors.push(`${handle}: unknown photo`);
      continue;
    }
    const drop = photo.kind === "plant" ? GEAR_FIELDS : PLANT_FIELDS;
    const kept: PhotoPatch = { ...patch };
    const dropped = drop.filter((f) => kept[f] !== undefined);
    for (const f of dropped) delete kept[f];
    if (dropped.length > 0) skipped.push({ handle, fields: dropped });
    if (Object.keys(kept).length === 0) continue;
    const full = path.resolve(photo.file);
    const photosDir = path.resolve(contentRoot, "photos") + path.sep;
    if (!full.startsWith(photosDir)) {
      errors.push(`${handle}: file is outside content/photos`);
      continue;
    }
    const before = readFileSync(full, "utf8");
    try {
      const text = editPhotoFile(before, kept);
      if (text !== before) writes.push({ file: full, text });
    } catch (err) {
      errors.push(`${handle}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (errors.length > 0) return fail(400, ...errors);

  for (const { file, text } of writes) {
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, text);
    renameSync(tmp, file);
  }
  const fresh = galleryData(roots).index;
  const touched = new Set(changes.map((c) => c.handle));
  return json(200, { photos: fresh.filter((p) => touched.has(p.handle)), skipped });
}

/** `name` is the decoded part of the URL after /media/thumbs/. */
export async function thumb(name: string, { mediaDir }: Roots): Promise<Reply> {
  if (!isReadyFile(mediaDir, name)) return fail(404, "not found");
  const source = path.join(mediaDir, "ready", name);
  const target = path.join(mediaDir, "thumbs", name);
  if (!existsSync(target) || statSync(target).mtimeMs < statSync(source).mtimeMs) {
    await mkdir(path.dirname(target), { recursive: true });
    const tmp = `${target}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
    await sharp(source)
      .resize({ width: 480, height: 480, fit: "inside", withoutEnlargement: true })
      .webp()
      .toFile(tmp);
    await rename(tmp, target);
  }
  return { status: 200, type: "image/webp", body: readFileSync(target) };
}

export function postAssign(body: string, roots: Roots): Reply {
  let input: unknown;
  try {
    input = JSON.parse(body);
  } catch {
    return fail(400, "body is not valid JSON");
  }
  try {
    return json(200, assign(input, roots));
  } catch (err) {
    if (err instanceof AssignError) return fail(400, ...err.errors);
    throw err;
  }
}

export function index(file: string = INDEX_HTML): Reply {
  return {
    status: 200,
    type: "text/html; charset=utf-8",
    body: existsSync(file) ? readFileSync(file) : "<p>Uploader server is running.</p>\n",
  };
}

// One service per content root: it holds the lock and the last preview.
const shared = new Map<string, Promise<PushService>>();
function sharedPushService(contentRoot: string): Promise<PushService> {
  let service = shared.get(contentRoot);
  if (!service) shared.set(contentRoot, (service = defaultPushService(contentRoot)));
  return service;
}

/** Routes on the raw URL, so `..` segments are never silently normalized away. */
export async function route(
  method: string,
  url: string,
  body: string,
  roots: Roots,
  push?: PushService,
): Promise<Reply> {
  const [pathname, query = ""] = url.split("?");
  try {
    if (method === "POST" && pathname === "/api/assign") return postAssign(body, roots);
    if (method === "POST" && pathname === "/api/gallery/edit") return editPhotos(body, roots);
    if (method === "POST" && (pathname === "/api/push/preview" || pathname === "/api/push/apply")) {
      const service = push ?? (await sharedPushService(roots.contentRoot));
      const result = await (pathname.endsWith("preview") ? service.preview() : service.apply());
      return json(result.status, result.body);
    }
    if (method === "GET") {
      if (pathname === "/") return index();
      if (pathname === "/api/inbox") return await inbox(roots);
      if (pathname === "/api/gallery") return gallery(query, roots);
      if (pathname === "/api/options") return options(roots);
      if (pathname === "/api/exposure") return checkExposure(query);
      if (pathname.startsWith("/media/thumbs/")) {
        let name: string;
        try {
          name = decodeURIComponent(pathname.slice("/media/thumbs/".length));
        } catch {
          return fail(400, "bad file name");
        }
        return await thumb(name, roots);
      }
    }
    return fail(404, "not found");
  } catch (err) {
    // Typically invalid content files: show the parser's message.
    return fail(500, err instanceof Error ? err.message : String(err));
  }
}

/**
 * Refuses requests made through another host name (DNS rebinding) and POSTs a
 * web page could send cross-site without a preflight.
 */
export function createUploader(roots: Roots, push?: PushService): Server {
  return createServer((req, res) => {
    const send = (reply: Reply) => {
      res.writeHead(reply.status, {
        "content-type": reply.type,
        "x-content-type-options": "nosniff",
      });
      res.end(reply.body);
    };
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? "")) {
      return send(fail(403, "use http://localhost"));
    }
    if (req.method === "POST" && !req.headers["content-type"]?.startsWith("application/json")) {
      return send(fail(415, "content-type must be application/json"));
    }
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size <= MAX_BODY) chunks.push(chunk);
    });
    req.on("end", () => {
      if (size > MAX_BODY) return send(fail(413, "body too large"));
      const body = Buffer.concat(chunks).toString("utf8");
      route(req.method ?? "GET", req.url ?? "/", body, roots, push).then(send);
    });
  });
}

const isDirectRun =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  const server = createUploader({ contentRoot: DEFAULT_CONTENT_ROOT, mediaDir: "media" });
  server.on("error", (err) => {
    console.error(`uploader: ${err.message}`);
    process.exitCode = 1;
  });
  server.listen(PORT, HOST, () => console.log(`uploader on http://localhost:${PORT}`));
}
