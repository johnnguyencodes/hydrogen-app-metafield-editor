import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as gearMapper from "../mappers/gear";
import { parsePullArgs, runPull } from "./pull";
import { runPush, type PushOptions } from "./push";
import { canonicalHash, loadState, REMOTE_ONLY, saveState } from "./state";
import { fakeShopify } from "./testShop";

let dir: string;
let options: PushOptions;
let shop: ReturnType<typeof fakeShopify>;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "pull-"));
  options = {
    contentRoot: join(dir, "content"),
    statePath: join(dir, "state.json"),
  };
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

async function pull(extra: { accept?: string; keepLocal?: boolean } = {}) {
  const lines: string[] = [];
  await runPull({ ...options, ...extra }, shop.request, (l) => lines.push(l));
  return lines.join("\n");
}

const fieldsOf = (handle: string) =>
  shop.metaobjects.find((m) => m.handle === handle)!.fields;

/** Two lens content files, pushed to the fake shop, with the push mutations cleared. */
async function twoLensesInShopify() {
  await gear("a", "summary: one");
  await gear("b", "summary: one");
  await runPush({ ...options, apply: true }, shop.request, () => {});
  shop.mutations.length = 0;
}

/** The hash pull itself would store for a metaobject, computed the same way. */
const remoteHashOf = (handle: string) => {
  const m = shop.metaobjects.find((meta) => meta.handle === handle)!;
  return canonicalHash(
    gearMapper.remoteToCanonical({
      handle: m.handle,
      type: m.type,
      fields: [...m.fields].map(([key, value]) => ({ key, value })),
      capabilities: { publishable: m.status ? { status: m.status as "ACTIVE" | "DRAFT" } : null },
    }),
  );
};

/** Every file under <dir>/content: paths and contents, in one comparable string. */
async function contentFiles(): Promise<string> {
  const files: string[] = [];
  const walk = async (root: string) => {
    for (const entry of await readdir(root, { withFileTypes: true })) {
      const full = join(root, entry.name);
      if (entry.isDirectory()) await walk(full);
      else files.push(full);
    }
  };
  await walk(join(dir, "content"));
  const parts: string[] = [];
  for (const full of files.sort()) {
    parts.push(`${full}\n${await readFile(full, "utf8")}`);
  }
  return parts.join("\n");
}

describe("pull", () => {
  it("diffs a changed remote field and does not mention the unchanged lens", async () => {
    await twoLensesInShopify();
    fieldsOf("a").set("summary", "admin edited");
    const out = await pull();
    expect(out).toContain(
      'summary: your file "one" | Shopify now "admin edited"',
    );
    expect(out).not.toContain("lens:b");
  });

  it("accepting one handle changes only that entry's remoteHash", async () => {
    await twoLensesInShopify();
    fieldsOf("a").set("summary", "admin a");
    fieldsOf("b").set("summary", "admin b");
    await gear("a", "summary: admin a");
    const before = await loadState(options.statePath);
    const out = await pull({ accept: "a" });
    expect(out).toContain("accepted lens:a");
    expect(out).not.toContain("accepted lens:b");
    const after = await loadState(options.statePath);
    expect(after.entities["lens:a"].remoteHash).toBe(remoteHashOf("a"));
    expect(after.entities["lens:a"].remoteHash).not.toBe(
      before.entities["lens:a"].remoteHash,
    );
    expect({
      ...after,
      entities: { ...after.entities, "lens:a": before.entities["lens:a"] },
    }).toEqual(before);
  });

  it("accept all updates every changed entry; the next preview is clean", async () => {
    await twoLensesInShopify();
    fieldsOf("a").set("summary", "admin a");
    fieldsOf("b").set("summary", "admin b");
    await gear("a", "summary: admin a");
    await gear("b", "summary: admin b");
    const out = await pull({ accept: "all" });
    expect(out).toContain("accepted lens:a");
    expect(out).toContain("accepted lens:b");
    expect(await pull()).toContain(
      "No changes in Shopify since the last sync.",
    );
  });

  it("sends no mutation, writes no content file, and preview keeps state.json text", async () => {
    await twoLensesInShopify();
    fieldsOf("a").set("summary", "admin edited");
    const filesBefore = await contentFiles();
    const stateBefore = await readFile(options.statePath!, "utf8");
    await pull();
    expect(await readFile(options.statePath!, "utf8")).toBe(stateBefore);
    await pull({ accept: "all" });
    expect(shop.mutations).toEqual([]);
    expect(await contentFiles()).toEqual(filesBefore);
  });

  it("lists entities deleted in Shopify and refuses to accept them", async () => {
    await twoLensesInShopify();
    shop.metaobjects.splice(
      shop.metaobjects.findIndex((m) => m.handle === "b"),
      1,
    );
    const out = await pull();
    expect(out).toContain("Deleted in Shopify");
    expect(out).toContain("lens:b");
    await expect(pull({ accept: "b" })).rejects.toThrow(/deleted in Shopify/);
  });

  it("rejects an ambiguous handle", async () => {
    await saveState(
      {
        version: 1,
        entities: {
          "lens:shared": { gid: "gid://m/1", localHash: "h", remoteHash: "h" },
          "camerabody:shared": {
            gid: "gid://m/2",
            localHash: "h",
            remoteHash: "h",
          },
        },
      },
      options.statePath,
    );
    await expect(pull({ accept: "shared" })).rejects.toThrow(/ambiguous/);
  });

  /** What the next push would do with each lens, from its preview. */
  async function plan() {
    const lines: string[] = [];
    await runPush(options, shop.request, (l) => lines.push(l));
    return lines.join("\n");
  }

  it("a matching file sets both hashes, so push then skips it", async () => {
    await twoLensesInShopify();
    fieldsOf("a").set("summary", "admin a");
    await gear("a", "summary: admin a");
    const before = (await loadState(options.statePath)).entities["lens:a"];
    await pull({ accept: "a" });
    const after = (await loadState(options.statePath)).entities["lens:a"];
    expect(after.remoteHash).toBe(remoteHashOf("a"));
    expect(after.localHash).not.toBe(before.localHash);
    expect(await plan()).toMatch(/skip +a\n/);
  });

  it("a differing file is refused with the diff and state is unchanged", async () => {
    await twoLensesInShopify();
    fieldsOf("a").set("summary", "admin a");
    const before = await readFile(options.statePath!, "utf8");
    const out = await pull({ accept: "a" });
    expect(out).toContain("refused lens:a");
    expect(out).toContain("--accept lens:a --keep-local");
    expect(out).toContain('summary: your file "one" | Shopify now "admin a"');
    expect(await readFile(options.statePath!, "utf8")).toBe(before);
  });

  it("--keep-local accepts a differing file, so push then updates it", async () => {
    await twoLensesInShopify();
    fieldsOf("a").set("summary", "admin a");
    const out = await pull({ accept: "a", keepLocal: true });
    expect(out).toContain("accepted lens:a");
    expect(await plan()).toMatch(/update +a\n/);
  });

  it("accept all applies the rule per entity and summarises", async () => {
    await twoLensesInShopify();
    fieldsOf("a").set("summary", "admin a");
    fieldsOf("b").set("summary", "admin b");
    await gear("a", "summary: admin a");
    const out = await pull({ accept: "all" });
    expect(out).toContain("accepted lens:a");
    expect(out).toContain("refused lens:b");
    expect(out).toContain("1 accepted, 1 refused");
  });

  it("a removed file needs --keep-local, so admin edits are not armed for delete", async () => {
    await twoLensesInShopify();
    fieldsOf("a").set("summary", "admin a");
    await rm(join(dir, "content", "gear", "a.md"));
    expect(await pull({ accept: "a" })).toContain("refused lens:a");
    expect(await pull({ accept: "a", keepLocal: true })).toContain(
      "accepted lens:a",
    );
    expect(await plan()).toMatch(/orphan +a:/);
  });

  it("an adopted entry with no file is accepted and stays remote-only", async () => {
    await twoLensesInShopify();
    const state = await loadState(options.statePath);
    state.entities["lens:a"].localHash = REMOTE_ONLY;
    await saveState(state, options.statePath);
    await rm(join(dir, "content", "gear", "a.md"));
    fieldsOf("a").set("summary", "admin a");
    await pull({ accept: "a", keepLocal: true });
    const after = (await loadState(options.statePath)).entities["lens:a"];
    expect(after.localHash).toBe(REMOTE_ONLY);
    expect(after.remoteHash).toBe(remoteHashOf("a"));
  });

  it("parsePullArgs parses --accept and rejects bad arguments", () => {
    expect(parsePullArgs(["--accept", "x"])).toEqual({ accept: "x" });
    expect(parsePullArgs(["--accept", "x", "--keep-local"])).toEqual({
      accept: "x",
      keepLocal: true,
    });
    expect(() => parsePullArgs(["--keep-local"])).toThrow(/only works with/);
    expect(() => parsePullArgs(["--accept"])).toThrow(/needs a handle/);
    expect(() => parsePullArgs(["--accept", "--force"])).toThrow(
      /needs a handle/,
    );
    expect(() => parsePullArgs(["--nope"])).toThrow(/Unknown argument/);
  });
});
