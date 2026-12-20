import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runPull } from "./pull";
import { runPush, type PushOptions } from "./push";
import { loadState } from "./state";
import { fakeShopify } from "./testShop";

const A = "photo-2025-01-01-000";
const B = "photo-2025-01-01-001";

let dir: string;
let options: PushOptions;
let shop: ReturnType<typeof fakeShopify>;
let upload: ReturnType<typeof vi.fn>;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "push-upload-"));
  options = {
    contentRoot: join(dir, "content"),
    statePath: join(dir, "state.json"),
    mediaRoot: dir,
  };
  shop = fakeShopify();
  shop.addProduct("cactus");
  upload = vi.fn().mockResolvedValue({ ok: true, status: 200 });
  vi.stubGlobal("fetch", upload);
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await rm(dir, { recursive: true, force: true });
});

async function write(path: string, text: string): Promise<void> {
  await mkdir(dirname(join(dir, path)), { recursive: true });
  await writeFile(join(dir, path), text);
}

async function photo(handle: string, source = `media/ready/${handle}.webp`) {
  await write(
    `content/photos/${handle}.md`,
    `---\nhandle: ${handle}\nkind: plant\nplant: cactus\ndate: 2025-01-01\nsource: ${source}\nalt: a ${handle}\n---\n`,
  );
}

async function photoWithFile(handle: string) {
  await photo(handle);
  await write(`media/ready/${handle}.webp`, "webp");
}

async function push(extra: PushOptions = {}) {
  const lines: string[] = [];
  const result = await runPush({ ...options, ...extra }, shop.request, (l) =>
    lines.push(l),
  );
  return { ...result, out: lines.join("\n") };
}

const state = async () => (await loadState(options.statePath)).entities;
const imageOf = (handle: string) =>
  shop.metaobjects.find((m) => m.handle === handle)?.fields.get("image");
const count = (name: string) =>
  shop.mutations.filter((m) => m.name === name).length;

describe("push image upload", () => {
  it("previews the uploads without doing them", async () => {
    await photoWithFile(A);
    const { out, errors } = await push();
    expect(errors).toBe(0);
    expect(out).toContain("would upload 1 image(s):");
    expect(out).toMatch(new RegExp(`${A} .*${A}\\.webp \\(1 KB\\)`));
    expect(shop.mutations).toEqual([]);
    expect(upload).not.toHaveBeenCalled();
    expect(await state()).toEqual({});
  });

  it("uploads once, references the file, and then skips", async () => {
    await photoWithFile(A);
    await push({ apply: true });
    const entry = (await state())[`photo:${A}`];
    expect(entry.gid).not.toBe("");
    expect(imageOf(A)).toBe(entry.file!.id);
    expect(shop.files.get(entry.file!.id)).toBe(`a ${A}`);

    const before = shop.mutations.length;
    const again = await push({ apply: true });
    expect(again.out).toMatch(new RegExp(`skip +${A}`));
    expect(shop.mutations.length).toBe(before);
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it("leaves no GID after a failed upload, but uploads the others", async () => {
    await photoWithFile(A);
    await photoWithFile(B);
    upload.mockResolvedValueOnce({ ok: false, status: 500 });
    const lines: string[] = [];
    await expect(
      runPush({ ...options, apply: true }, shop.request, (l) => lines.push(l)),
    ).rejects.toThrow(`photo:${A}`);
    expect(lines.join("\n")).toContain(`upload failed photo:${A}`);
    expect((await state())[`photo:${A}`]).toBeUndefined();
    expect((await state())[`photo:${B}`].file).toBeDefined();
    expect(count("pushUpsert")).toBe(0);

    await push({ apply: true });
    expect(upload).toHaveBeenCalledTimes(3);
    expect(imageOf(A)).toBe((await state())[`photo:${A}`].file!.id);
  });

  it("does not upload again when the upsert failed", async () => {
    await photoWithFile(A);
    shop.failOnMutation(3); // staged upload, file create, upsert
    await expect(push({ apply: true })).rejects.toThrow("boom");
    const entry = (await state())[`photo:${A}`];
    expect(entry.gid).toBe("");
    expect(entry.file).toBeDefined();

    // Pull has nothing to say about a photo that is not in Shopify yet.
    const lines: string[] = [];
    await runPull(options, shop.request, (l) => lines.push(l));
    expect(lines.join("\n")).not.toContain("Deleted");

    shop.failOnMutation(0);
    const retry = await push({ apply: true });
    expect(retry.out).toMatch(new RegExp(`create +${A}`));
    expect(upload).toHaveBeenCalledTimes(1);
    expect(imageOf(A)).toBe(entry.file!.id);
  });

  const quick = { uploadTiming: { pollIntervalMs: 1, timeoutMs: 5 } };

  async function timedOut(): Promise<string> {
    await photoWithFile(A);
    shop.setFileStatus("PROCESSING");
    await expect(push({ apply: true, ...quick })).rejects.toThrow(`photo:${A}`);
    const { file, gid } = (await state())[`photo:${A}`];
    expect(gid).toBe("");
    expect(file).toEqual({ id: file!.id });
    expect(count("pushUpsert")).toBe(0);
    return file!.id;
  }

  it("polls the same file after a timeout and uploads nothing new", async () => {
    const id = await timedOut();
    const preview = await push();
    expect(preview.out).toContain(`would check the earlier upload of ${A} (${id})`);
    expect(preview.out).not.toContain("would upload");

    // Still processing: it keeps the id.
    await expect(push({ apply: true, ...quick })).rejects.toThrow(`photo:${A}`);
    expect((await state())[`photo:${A}`].file).toEqual({ id });

    shop.setFileStatus("READY");
    await rm(join(dir, "media/ready", `${A}.webp`)); // not needed to poll
    await push({ apply: true, ...quick });
    expect(count("pushFileCreate")).toBe(1);
    expect(upload).toHaveBeenCalledTimes(1);
    expect((await state())[`photo:${A}`].file?.url).toBeDefined();
    expect(imageOf(A)).toBe(id);
  });

  for (const [name, status] of [["FAILED", "FAILED"], ["gone", null]] as const) {
    it(`uploads once more when the earlier file is ${name}`, async () => {
      const dead = await timedOut();
      shop.setFileStatus(status);
      const request: typeof shop.request = async (query, variables) => {
        // The replacement file is fine.
        if (query.includes("pushFileCreate")) shop.setFileStatus("READY");
        return shop.request(query, variables);
      };
      await runPush({ ...options, apply: true, ...quick }, request, () => {});
      expect(count("pushFileCreate")).toBe(2);
      expect(upload).toHaveBeenCalledTimes(2);
      const { file } = (await state())[`photo:${A}`];
      expect(file!.id).not.toBe(dead);
      expect(imageOf(A)).toBe(file!.id);
    });
  }

  it("ignores a file-only entry whose content file is gone", async () => {
    await photoWithFile(A);
    shop.failOnMutation(3);
    await expect(push({ apply: true })).rejects.toThrow("boom");
    shop.failOnMutation(0);
    await rm(join(dir, "content/photos", `${A}.md`));
    const { out } = await push({ apply: true, delete: true });
    expect(out).toMatch(new RegExp(`skip +${A}: file uploaded, no content file`));
  });

  it("names the photo and path of a missing file and applies nothing", async () => {
    await photo(A);
    await photoWithFile(B);
    for (const apply of [false, true]) {
      const { out, errors } = await push({ apply });
      expect(errors).toBe(1);
      expect(out).toContain(
        `${A}: image file not found: ${join(dir, "media/ready", `${A}.webp`)}`,
      );
    }
    expect(shop.mutations).toEqual([]);
    expect(upload).not.toHaveBeenCalled();
  });

  it("accepts a source written with ./", async () => {
    await photoWithFile(A);
    await photo(A, `./media/ready/${A}.webp`);
    await push({ apply: true });
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it("uploads only what --only writes", async () => {
    await photoWithFile(A);
    await photoWithFile(B);
    await push({ apply: true, only: B });
    expect(upload).toHaveBeenCalledTimes(1);
    expect((await state())[`photo:${A}`]).toBeUndefined();
  });

  it("adds an image to a photo pushed without one", async () => {
    await photo(A, "elsewhere.jpg");
    await push({ apply: true });
    expect(imageOf(A)).toBeUndefined();
    await photoWithFile(A);
    await push({ apply: true });
    expect(imageOf(A)).toBe((await state())[`photo:${A}`].file!.id);
  });

  it("keeps an image the photo already has in Shopify", async () => {
    await photo(A, "elsewhere.jpg");
    await push({ apply: true });
    shop.metaobjects[0].fields.set("image", "gid://file/admin");
    await photoWithFile(A);
    await push({ apply: true, force: true });
    expect(upload).not.toHaveBeenCalled();
    expect(imageOf(A)).toBe("gid://file/admin");
  });
});
