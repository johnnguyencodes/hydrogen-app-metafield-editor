import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parsePushArgs, runPush, type PushOptions } from "./push";
import type { Request } from "./pushShopify";
import { loadState } from "./state";

type Meta = { id: string; type: string; handle: string; fields: Map<string, string> };
type Product = {
  id: string;
  handle: string;
  title: string;
  descriptionHtml: string;
  status: string;
  metafields: Map<string, string>;
};

/** An in-memory store behind the same request() signature as adminRequest. */
function fakeShopify() {
  const metaobjects: Meta[] = [];
  const products: Product[] = [];
  const mutations: { name: string; variables: any }[] = [];
  let nextId = 1;
  let failOn = 0;

  const metaNode = (m: Meta) => ({
    id: m.id,
    type: m.type,
    handle: m.handle,
    fields: [...m.fields].map(([key, value]) => ({ key, value })),
  });
  const productNode = ({ metafields, ...p }: Product) => ({
    ...p,
    metafields: {
      nodes: [...metafields].map(([k, value]) => {
        const [namespace, key] = k.split(".");
        return { namespace, key, value };
      }),
    },
  });

  const request = (async (query: string, variables: any = {}) => {
    const [, kind, name] = /^\s*(query|mutation)\s+(\w+)/.exec(query)!;
    if (kind === "mutation") {
      mutations.push({ name, variables });
      if (mutations.length === failOn) throw new Error("boom");
    }
    switch (name) {
      case "pushMetaobjects":
        return {
          metaobjects: {
            nodes: metaobjects.filter((m) => m.type === variables.type).map(metaNode),
            pageInfo: { hasNextPage: false, endCursor: null },
          },
        };
      case "pushProducts":
        return { products: { nodes: products.map(productNode) } };
      case "pushReadMetaobject":
        return { metaobject: metaNode(metaobjects.find((m) => m.id === variables.id)!) };
      case "pushReadProduct":
        return { product: productNode(products.find((p) => p.id === variables.id)!) };
      case "pushUpsert": {
        const { type, handle } = variables.handle;
        let meta = metaobjects.find((m) => m.type === type && m.handle === handle);
        if (!meta) {
          meta = { id: `gid://m/${nextId++}`, type, handle, fields: new Map() };
          metaobjects.push(meta);
        }
        for (const { key, value } of variables.metaobject.fields) {
          if (value === "") meta.fields.delete(key);
          else meta.fields.set(key, value);
        }
        return { metaobjectUpsert: { metaobject: { id: meta.id }, userErrors: [] } };
      }
      case "pushProductUpdate": {
        const { id, metafields, ...rest } = variables.product;
        const product = products.find((p) => p.id === id)!;
        Object.assign(product, rest);
        for (const m of metafields) {
          product.metafields.set(`${m.namespace}.${m.key}`, m.value);
        }
        return { productUpdate: { userErrors: [] } };
      }
      case "pushMetafieldsDelete":
        for (const m of variables.metafields) {
          products
            .find((p) => p.id === m.ownerId)!
            .metafields.delete(`${m.namespace}.${m.key}`);
        }
        return { metafieldsDelete: { userErrors: [] } };
      case "pushDelete":
        metaobjects.splice(metaobjects.findIndex((m) => m.id === variables.id), 1);
        return { metaobjectDelete: { userErrors: [] } };
      default:
        throw new Error(`unexpected ${name}`);
    }
  }) as Request;

  return {
    request,
    metaobjects,
    products,
    mutations,
    failOnMutation: (n: number) => (failOn = n),
    addProduct(handle: string) {
      products.push({
        id: `gid://p/${handle}`,
        handle,
        title: "Old",
        descriptionHtml: "",
        status: "ACTIVE",
        metafields: new Map(),
      });
    },
  };
}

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
