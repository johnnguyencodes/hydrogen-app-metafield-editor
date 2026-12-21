import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { mkdir, rename } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { GEAR_TYPES } from "../../schema/definitions";
import { loadGear } from "../content/gear";
import { loadPhotos, photoMap } from "../content/photos";
import { loadPlants } from "../content/plants";
import { loadPosts } from "../content/posts";
import { DEFAULT_CONTENT_ROOT, listMarkdown } from "../content/shared";
import { readExifSuggestions } from "../media/prepare";
import { buildGalleryIndex } from "./galleryIndex";
import { filterGallery } from "./galleryFilter";
import { USAGE_TYPES, type GalleryFilter, type UsageType } from "./galleryTypes";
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

export function options({ contentRoot }: Roots): Reply {
  const photos = photoMap(loadPhotos(contentRoot));
  const plants = loadPlants(photos, contentRoot).map((plant) => ({
    handle: plant.handle,
    journalDates: [...new Set(plant.journal.map((e) => e.date))],
  }));
  const all = loadGear(photos, contentRoot);
  const gear = Object.fromEntries(
    GEAR_TYPES.map((type) => [type, all.filter((g) => g.type === type).map((g) => g.handle)]),
  );
  return json(200, { plants, gear });
}

/** Every photo with its usage, filtered by the query string (read-only). */
export function gallery(query: string, { contentRoot }: Roots): Reply {
  const params = new URLSearchParams(query);
  const photos = loadPhotos(contentRoot);
  const map = photoMap(photos);
  const plants = loadPlants(map, contentRoot);
  const gear = loadGear(map, contentRoot);
  const posts = loadPosts(map, contentRoot);
  const files: Record<string, string> = {};
  for (const rel of listMarkdown(contentRoot, "photos", { recursive: true })) {
    files[path.posix.basename(rel, ".md")] = path.join(contentRoot, rel);
  }
  const all = buildGalleryIndex({ photos, files, gear, plants, posts });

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
    gear: gear.map((g) => ({ handle: g.handle, name: g.display_name })),
  });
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

/** Routes on the raw URL, so `..` segments are never silently normalized away. */
export async function route(
  method: string,
  url: string,
  body: string,
  roots: Roots,
): Promise<Reply> {
  const [pathname, query = ""] = url.split("?");
  try {
    if (method === "POST" && pathname === "/api/assign") return postAssign(body, roots);
    if (method === "GET") {
      if (pathname === "/") return index();
      if (pathname === "/api/inbox") return await inbox(roots);
      if (pathname === "/api/gallery") return gallery(query, roots);
      if (pathname === "/api/options") return options(roots);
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
export function createUploader(roots: Roots): Server {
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
      route(req.method ?? "GET", req.url ?? "/", body, roots).then(send);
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
