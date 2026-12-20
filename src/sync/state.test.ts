import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { canonicalHash, classify, loadState, saveState } from "./state";
import type { EntityState, SyncState } from "./state";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "sync-state-test-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function statePath(): string {
  return join(dir, "state.json");
}

function entityState(overrides: Partial<EntityState> = {}): EntityState {
  return {
    gid: "gid://shopify/Product/123",
    localHash: "local-hash",
    remoteHash: "remote-hash",
    ...overrides,
  };
}

describe("classify", () => {
  const state: EntityState = {
    gid: "gid://shopify/Product/123",
    localHash: "local-abc",
    remoteHash: "remote-abc",
  };

  it("returns skip when local and remote are both unchanged", () => {
    expect(
      classify({
        localHash: "local-abc",
        remoteHash: "remote-abc",
        state,
        remoteExists: true,
      })
    ).toBe("skip");
  });

  it("returns update when only the local file changed", () => {
    expect(
      classify({
        localHash: "local-xyz",
        remoteHash: "remote-abc",
        state,
        remoteExists: true,
      })
    ).toBe("update");
  });

  it("returns remote-changed when only the remote changed", () => {
    expect(
      classify({
        localHash: "local-abc",
        remoteHash: "remote-xyz",
        state,
        remoteExists: true,
      })
    ).toBe("remote-changed");
  });

  it("returns conflict when both local and remote changed", () => {
    expect(
      classify({
        localHash: "local-xyz",
        remoteHash: "remote-xyz",
        state,
        remoteExists: true,
      })
    ).toBe("conflict");
  });

  it("returns create when there is no state and no remote entity", () => {
    expect(
      classify({
        localHash: "local-abc",
        remoteHash: null,
        state: undefined,
        remoteExists: false,
      })
    ).toBe("create");
  });

  it("returns adopt-needed when there is no state but the remote exists", () => {
    expect(
      classify({
        localHash: "local-abc",
        remoteHash: null,
        state: undefined,
        remoteExists: true,
      })
    ).toBe("adopt-needed");
  });

  it("returns orphan when the local file is deleted but state exists", () => {
    expect(
      classify({
        localHash: null,
        remoteHash: "remote-abc",
        state,
        remoteExists: true,
      })
    ).toBe("orphan");
  });

  it("returns skip when the local file is deleted and there is no state", () => {
    expect(
      classify({
        localHash: null,
        remoteHash: null,
        state: undefined,
        remoteExists: false,
      })
    ).toBe("skip");
  });

  it("returns remote-changed when the entity was deleted in admin", () => {
    expect(
      classify({
        localHash: "local-abc",
        remoteHash: null,
        state,
        remoteExists: false,
      })
    ).toBe("remote-changed");
  });

  it("treats a null remoteHash with remoteExists true as unchanged", () => {
    expect(
      classify({
        localHash: "local-abc",
        remoteHash: null,
        state,
        remoteExists: true,
      })
    ).toBe("skip");
  });
});

describe("canonicalHash", () => {
  it("ignores key order, including nested objects", () => {
    const a = { b: 1, a: { d: 4, c: { z: 1, y: 2 } }, list: [1, 2] };
    const b = { list: [1, 2], a: { c: { y: 2, z: 1 }, d: 4 }, b: 1 };
    expect(canonicalHash(a)).toBe(canonicalHash(b));
  });

  it("treats array order as significant", () => {
    expect(canonicalHash([1, 2])).not.toBe(canonicalHash([2, 1]));
    expect(canonicalHash({ list: [1, 2] })).not.toBe(
      canonicalHash({ list: [2, 1] })
    );
  });

  it("ignores undefined object values", () => {
    expect(canonicalHash({ a: 1, b: undefined })).toBe(
      canonicalHash({ a: 1 })
    );
    expect(canonicalHash({ nested: { a: 1, b: undefined } })).toBe(
      canonicalHash({ nested: { a: 1 } })
    );
  });
});

describe("loadState", () => {
  it("returns a fresh empty state when the file is missing", async () => {
    const first = await loadState(statePath());
    const second = await loadState(statePath());
    expect(first).toEqual({ version: 1, entities: {} });
    expect(first).not.toBe(second);
    first.entities["photo:one"] = entityState();
    expect(second.entities).toEqual({});
  });

  it("throws an error naming the path when the file is invalid JSON", async () => {
    await writeFile(statePath(), "{not valid json");
    await expect(loadState(statePath())).rejects.toThrow(statePath());
  });
});

describe("saveState", () => {
  it("writes entity keys sorted with a trailing newline", async () => {
    const state: SyncState = {
      version: 1,
      entities: {
        "product:euphorbia-obesa": entityState(),
        "photo:photo-2025-08-22-012": entityState(),
        "photo:aaa": entityState(),
      },
    };
    await saveState(state, statePath());

    const raw = await readFile(statePath(), "utf8");
    expect(raw.endsWith("\n")).toBe(true);
    expect(raw.endsWith("\n\n")).toBe(false);

    const parsed = JSON.parse(raw) as SyncState;
    expect(Object.keys(parsed.entities)).toEqual([
      "photo:aaa",
      "photo:photo-2025-08-22-012",
      "product:euphorbia-obesa",
    ]);
    expect(Object.keys(state.entities)).toEqual([
      "product:euphorbia-obesa",
      "photo:photo-2025-08-22-012",
      "photo:aaa",
    ]);
  });

  it("round trips through loadState", async () => {
    const state: SyncState = {
      version: 1,
      entities: {
        "photo:photo-2025-08-22-012": entityState({
          gid: "gid://shopify/MediaImage/456",
          file: {
            id: "789",
            url: "https://cdn.example.com/a.jpg",
            width: 100,
            height: 200,
          },
        }),
      },
    };
    await saveState(state, statePath());
    expect(await loadState(statePath())).toEqual(state);
  });

  it("creates missing parent directories", async () => {
    const nested = join(dir, "a", "b", "state.json");
    await saveState({ version: 1, entities: {} }, nested);
    expect(await loadState(nested)).toEqual({ version: 1, entities: {} });
  });

  it("leaves no temp files behind", async () => {
    await saveState({ version: 1, entities: {} }, statePath());
    const entries = await readdir(dir);
    expect(entries).toEqual(["state.json"]);
  });
});
