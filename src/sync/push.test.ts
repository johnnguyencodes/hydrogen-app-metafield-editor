import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parsePushArgs, runPush, type PushOptions } from "./push";
import { loadState } from "./state";
import { fakeShopify } from "./testShop";

let dir: string;
let options: PushOptions;
let shop: ReturnType<typeof fakeShopify>;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "push-"));
  options = { contentRoot: join(dir, "content"), statePath: join(dir, "state.json") };
  shop = fakeShopify();
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function file(path: string, front: string, body = ""): Promise<void> {
  const full = join(dir, "content", path);
  await mkdir(dirname(full), { recursive: true });
  await writeFile(full, `---\n${front}\n---\n${body}`);
}

const gear = (handle: string, extra = "", type = "lens") =>
  file(
    `gear/${handle}.md`,
    `handle: ${handle}\ntype: ${type}\ndisplay_name: ${handle}\ndate: 2025-01-01\n${extra}`,
  );

async function push(extra: PushOptions = {}) {
  const lines: string[] = [];
  const result = await runPush({ ...options, ...extra }, shop.request, (l) =>
    lines.push(l),
  );
  return { ...result, out: lines.join("\n") };
}

const state = async () => (await loadState(options.statePath)).entities;
const fieldsOf = (handle: string) =>
  shop.metaobjects.find((m) => m.handle === handle)!.fields;

describe("push", () => {
  it("previews without a single mutation or state write", async () => {
    await gear("a");
    const { out } = await push({ delete: true, force: true });
    expect(out).toMatch(/create +a/);
    expect(shop.mutations).toEqual([]);
    expect(await state()).toEqual({});
  });

  it("creates, then skips the untouched and diffs the edited", async () => {
    await gear("a", "summary: one");
    await gear("b");
    await push({ apply: true });
    expect((await state())["lens:a"].gid).toBe(shop.metaobjects[0].id);
    await gear("a", "summary: two");
    const { out } = await push();
    expect(out).toMatch(/update +a/);
    expect(out).toContain('summary: local "two" | remote "one"');
    expect(out).toMatch(/skip +b/);
  });

  it("refuses an admin change unless forced", async () => {
    await gear("a", "summary: one");
    await push({ apply: true });
    fieldsOf("a").set("summary", "admin");
    const before = shop.mutations.length;
    const refused = await push({ apply: true });
    expect(refused.plan).toMatchObject([
      { key: "lens:a", action: "refuse", note: "admin changed; run pull" },
    ]);
    expect(refused.plan[0].diff?.length).toBeGreaterThan(0);
    expect(refused.out).toMatch(/refuse +a: admin changed; run pull/);
    expect(refused.out).toContain('remote "admin"');
    expect(shop.mutations.length).toBe(before);
    await push({ apply: true, force: true });
    expect(fieldsOf("a").get("summary")).toBe("one");
    expect((await push()).out).toMatch(/skip +a/);
  });

  it("reports a conflict when both sides changed", async () => {
    await gear("a", "summary: one");
    await push({ apply: true });
    fieldsOf("a").set("summary", "admin");
    await gear("a", "summary: two");
    expect((await push()).out).toMatch(/conflict +a/);
  });

  it("clears a removed field", async () => {
    await gear("a", "summary: one");
    await push({ apply: true });
    await gear("a");
    await push({ apply: true });
    expect(shop.mutations.at(-1)!.variables.metaobject.fields).toContainEqual({
      key: "summary",
      value: "",
    });
    expect(fieldsOf("a").has("summary")).toBe(false);
  });

  it("adopts without mutating, and keeps differences as an update", async () => {
    for (const handle of ["same", "differs", "admin-only"]) {
      shop.metaobjects.push({
        id: `gid://m/${handle}`,
        type: "lens",
        handle,
        status: "ACTIVE", // gear is published
        fields: new Map([
          ["display_name", handle],
          ["date", "2025-01-01"],
        ]),
      });
    }
    await gear("same");
    await gear("differs", "summary: local");
    const preview = await push();
    expect(preview.out).toMatch(/adopt-needed +admin-only/);
    await push({ adopt: true });
    expect(shop.mutations).toEqual([]);
    expect(Object.keys(await state()).sort()).toEqual([
      "lens:admin-only",
      "lens:differs",
      "lens:same",
    ]);
    const { out } = await push({ apply: false });
    expect(out).toMatch(/skip +same/);
    expect(out).toMatch(/update +differs/);
    // Never had a file, so it is not an orphan and --delete leaves it.
    expect(out).toMatch(/skip +admin-only/);
    await push({ apply: true, delete: true });
    expect(shop.metaobjects).toHaveLength(3);
  });

  it("saves state after each success and stops at the first failure", async () => {
    await gear("a");
    await gear("b");
    await gear("c");
    shop.failOnMutation(2);
    await expect(push({ apply: true })).rejects.toThrow("boom");
    expect(Object.keys(await state())).toEqual(["lens:a"]);
    expect(shop.mutations).toHaveLength(2);
  });

  it("writes a new photo and its new gear, despite the order", async () => {
    shop.addProduct("cactus");
    await gear("x", "main_photo: photo-2025-01-01-000", "camerabody");
    await gear("y", "", "lens");
    await gear("f", "", "filmstock");
    await gear("m", "", "filmformat");
    await file(
      "photos/p.md",
      "handle: photo-2025-01-01-000\nkind: photography\ndate: 2025-01-01\nsource: a.jpg\nalt: a\ncamera: x\nlens: y\nfilm: f\nformat: m",
    );
    await push({ apply: true });
    expect(fieldsOf("photo-2025-01-01-000").get("lens")).toMatch(/^gid:/);
    expect(fieldsOf("x").get("main_photo")).toMatch(/^gid:/);
    expect((await push()).out).not.toMatch(/update|create|refuse|conflict/);
  });

  it("never empties a photo image that no file here provides", async () => {
    shop.addProduct("cactus");
    await file(
      "photos/p.md",
      "handle: photo-2025-01-01-000\nkind: plant\nplant: cactus\ndate: 2025-01-01\nsource: a.jpg\nalt: a",
    );
    await push({ apply: true });
    fieldsOf("photo-2025-01-01-000").set("image", "gid://file/1");
    await push({ apply: true, force: true });
    expect(fieldsOf("photo-2025-01-01-000").get("image")).toBe("gid://file/1");
  });

  it("updates a product and deletes removed metafields", async () => {
    shop.addProduct("cactus");
    await file("plants/cactus/index.md", "handle: cactus\ntitle: New\nwatering: weekly", "Hi");
    await push({ adopt: true });
    await push({ apply: true });
    expect(shop.products[0].metafields.get("plant.watering-frequency")).toBe("weekly");
    await file("plants/cactus/index.md", "handle: cactus\ntitle: New");
    await push({ apply: true });
    expect(shop.mutations.at(-1)!.name).toBe("pushMetafieldsDelete");
    expect(shop.products[0].metafields.size).toBe(0);
    expect(shop.products[0].descriptionHtml).toBe("");
    expect(shop.products[0].status).toBe("ACTIVE");
  });

  it("errors on a plant with no product and applies nothing", async () => {
    await gear("a");
    await file("plants/ghost/index.md", "handle: ghost\ntitle: Ghost");
    const { errors, out } = await push({ apply: true });
    expect(errors).toBe(1);
    expect(out).toMatch(/error +ghost: no product/);
    expect(shop.mutations).toEqual([]);
  });

  it("limits --only to one entity and fails on a reference outside it", async () => {
    await gear("a", "main_photo: photo-2025-01-01-000");
    await gear("b");
    shop.addProduct("cactus");
    await file(
      "photos/p.md",
      "handle: photo-2025-01-01-000\nkind: plant\nplant: cactus\ndate: 2025-01-01\nsource: a.jpg\nalt: a",
    );
    const alone = await push({ apply: true, only: "a" });
    expect(alone.out).toMatch(/no GID for photo/);
    expect(shop.mutations).toEqual([]);
    await push({ apply: true, only: "b" });
    expect(shop.metaobjects.map((m) => m.handle)).toEqual(["b"]);
  });

  it("deletes orphan metaobjects but never products", async () => {
    await gear("a");
    shop.addProduct("cactus");
    await file("plants/cactus/index.md", "handle: cactus\ntitle: Old");
    await push({ adopt: true });
    await push({ apply: true });
    await rm(join(dir, "content"), { recursive: true });

    const before = shop.mutations.length;
    await push({ delete: true });
    await push({ apply: true });
    expect(shop.mutations.length).toBe(before);

    const { out } = await push({ apply: true, delete: true });
    expect(shop.mutations.slice(before).map((m) => m.name)).toEqual(["pushDelete"]);
    expect(out).toContain("refused to delete product:cactus");
    expect(shop.products).toHaveLength(1);
    expect(Object.keys(await state())).toEqual(["product:cactus"]);
  });

  it("publishes a post as ACTIVE, and a draft flip is an update", async () => {
    shop.addProduct("cactus");
    await file(
      "photos/p.md",
      "handle: photo-2025-01-01-000\nkind: plant\nplant: cactus\ndate: 2025-01-01\nsource: a.jpg\nalt: a",
    );
    const post = (extra = "") =>
      file(
        "posts/p.md",
        `title: P\nslug: p\nsection: plants\ndate: 2025-01-02\nexcerpt: e\nhero: photo-2025-01-01-000\n${extra}`,
      );
    const statusOf = () => shop.metaobjects.find((m) => m.type === "post")!.status;
    const upserts = () => shop.mutations.filter((m) => m.name === "pushUpsert");

    await post("draft: true");
    await push({ apply: true });
    expect(statusOf()).toBe("DRAFT");
    expect(upserts().at(-1)!.variables.metaobject.capabilities).toEqual({
      publishable: { status: "DRAFT" },
    });
    expect((await push()).out).not.toMatch(/update|create|refuse|conflict/);

    await post();
    const preview = await push();
    expect(preview.out).toMatch(/update +p/);
    expect(preview.out).toContain('status: local "ACTIVE" | remote "DRAFT"');
    expect(statusOf()).toBe("DRAFT");

    await push({ apply: true });
    expect(statusOf()).toBe("ACTIVE");
    expect((await push()).out).not.toMatch(/update|create|refuse|conflict/);
  });

  it("prints every validation error", async () => {
    await file("gear/a.md", "handle: a");
    await file("posts/p.md", "slug: p");
    await expect(push()).rejects.toThrow(/gear\/a\.md[\s\S]*posts\/p\.md/);
  });

  it("parses arguments", () => {
    expect(parsePushArgs(["--apply", "--only", "a"])).toEqual({ apply: true, only: "a" });
    expect(() => parsePushArgs(["--only"])).toThrow();
    expect(() => parsePushArgs(["--aply"])).toThrow("Unknown argument");
  });
});
