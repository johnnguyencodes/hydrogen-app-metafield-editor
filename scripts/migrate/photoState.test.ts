import { describe, expect, it } from "vitest";
import type { SyncState } from "../../src/sync/state";
import type { Photo } from "../../src/content/photos";
import { fetchFiles, seedFileIds } from "./photoState";

type RequestFn = <T>(
  query: string,
  variables?: Record<string, unknown>,
) => Promise<T>;

function photo(handle: string, source: string): Photo {
  return { handle, kind: "photography", date: "2025-01-01", source, alt: "" };
}

function emptyState(): SyncState {
  return { version: 1, entities: {} };
}

describe("fetchFiles", () => {
  it("pages until hasNextPage is false, passing `after` on later calls", async () => {
    const calls: Array<Record<string, unknown>> = [];
    const pages = [
      {
        files: {
          nodes: [
            { id: "gid://a", image: { url: "https://cdn/a.png" } },
            { id: "gid://b" },
          ],
          pageInfo: { hasNextPage: true, endCursor: "cur1" },
        },
      },
      {
        files: {
          nodes: [
            { id: "gid://c", image: { url: "https://cdn/c.png" } },
            { id: "gid://d", image: {} },
          ],
          pageInfo: { hasNextPage: false, endCursor: null },
        },
      },
    ];
    const request: RequestFn = async (_query, variables) => {
      calls.push(variables ?? {});
      return pages[calls.length - 1] as never;
    };

    const files = await fetchFiles(request);

    expect(calls).toHaveLength(2);
    expect(calls[1]!.after).toBe("cur1");
    expect(files).toEqual([
      { id: "gid://a", url: "https://cdn/a.png" },
      { id: "gid://c", url: "https://cdn/c.png" },
    ]);
  });

  it("drops nodes without an image url", async () => {
    const request: RequestFn = async () =>
      ({
        files: {
          nodes: [{ id: "gid://x" }, { id: "gid://y", image: {} }, null],
          pageInfo: { hasNextPage: false, endCursor: null },
        },
      }) as never;

    expect(await fetchFiles(request)).toEqual([]);
  });
});

describe("seedFileIds", () => {
  const files = [
    { id: "gid://remote/1", url: "https://cdn/a.png?v=2" },
    { id: "gid://remote/2", url: "https://cdn/b.png" },
  ];

  it("matches photos ignoring the ?v= query", () => {
    const { state, matched, unmatched } = seedFileIds(
      emptyState(),
      [photo("photo-2025-01-01-001", "https://cdn/a.png?v=9")],
      files,
    );

    expect(matched).toEqual(["photo-2025-01-01-001"]);
    expect(unmatched).toEqual([]);
    expect(state.entities["photo:photo-2025-01-01-001"]).toEqual({
      gid: "",
      localHash: "",
      remoteHash: "",
      file: { id: "gid://remote/1", url: "https://cdn/a.png" },
    });
  });

  it("reports unmatched photos and keeps existing gid/hashes", () => {
    const input: SyncState = {
      version: 1,
      entities: {
        "photo:photo-2025-01-01-001": {
          gid: "gid://existing",
          localHash: "abc",
          remoteHash: "def",
        },
        "photo:other": { gid: "gid://other", localHash: "x", remoteHash: "y" },
      },
    };

    const { state, matched, unmatched } = seedFileIds(
      input,
      [photo("photo-2025-01-01-001", "https://cdn/a.png"), photo("photo-nope", "https://cdn/missing.png")],
      files,
    );

    expect(matched).toEqual(["photo-2025-01-01-001"]);
    expect(unmatched).toEqual(["photo-nope"]);
    expect(state.entities["photo:photo-2025-01-01-001"]).toEqual({
      gid: "gid://existing",
      localHash: "abc",
      remoteHash: "def",
      file: { id: "gid://remote/1", url: "https://cdn/a.png" },
    });
    expect(state.entities["photo:other"]).toEqual({
      gid: "gid://other",
      localHash: "x",
      remoteHash: "y",
    });
  });

  it("does not mutate the input state", () => {
    const input: SyncState = {
      version: 1,
      entities: { "photo:keep": { gid: "g", localHash: "l", remoteHash: "r" } },
    };
    const snapshot = JSON.parse(JSON.stringify(input));

    const { state } = seedFileIds(input, [photo("photo-new", "https://cdn/b.png")], files);

    expect(input).toEqual(snapshot);
    expect(state).not.toBe(input);
    expect(state.entities).not.toBe(input.entities);
    expect(state.entities["photo:photo-new"]?.file?.id).toBe("gid://remote/2");
  });

  it("keeps the file whose id sorts first on a stripped-url collision", () => {
    const dupes = [
      { id: "gid://z", url: "https://cdn/a.png?v=1" },
      { id: "gid://a", url: "https://cdn/a.png?v=2" },
    ];
    const { state } = seedFileIds(
      emptyState(),
      [photo("photo-2025-01-01-001", "https://cdn/a.png")],
      dupes,
    );

    expect(state.entities["photo:photo-2025-01-01-001"]?.file?.id).toBe("gid://a");
  });

  it("is deterministic: seeding twice on its own output is deep-equal", () => {
    const photos = [
      photo("photo-2025-01-01-001", "https://cdn/a.png?v=1"),
      photo("photo-2025-01-01-002", "https://cdn/b.png"),
    ];
    const first = seedFileIds(emptyState(), photos, files).state;
    const second = seedFileIds(first, photos, files).state;

    expect(second).toEqual(first);
  });
});