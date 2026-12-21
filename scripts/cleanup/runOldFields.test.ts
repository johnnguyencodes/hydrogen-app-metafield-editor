import { describe, expect, it, vi } from "vitest";
import { runOldFields, withRetry } from "./runOldFields";

/** A tiny fake store that records mutations. */
function fakeStore(opts: { missingImage?: boolean; userError?: boolean } = {}) {
  const calls: { name: string; vars: any }[] = [];
  const state = {
    images: true,
    journal: true,
    defs: true,
    photoFields: ["image", "image_url", "file_type"],
  };
  const request: any = async (query: string, vars: any) => {
    if (query.includes("oldFieldProducts"))
      return {
        products: {
          nodes: [
            {
              id: "p1",
              handle: "a",
              images: state.images ? { id: "m1" } : null,
              journal: state.journal ? { id: "m2" } : null,
            },
          ],
          pageInfo: { hasNextPage: false, endCursor: null },
        },
      };
    if (query.includes("oldFieldPhotos"))
      return {
        metaobjects: {
          nodes: [
            {
              id: "x1",
              handle: "x",
              fields: [
                { key: "image", value: opts.missingImage ? null : "gid://f/1" },
                { key: "image_url", value: "u" },
              ],
            },
          ],
          pageInfo: { hasNextPage: false, endCursor: null },
        },
      };
    if (query.includes("oldFieldDefinitions"))
      return {
        metafieldDefinitions: {
          nodes: state.defs
            ? [
                { id: "d1", key: "images" },
                { id: "d2", key: "journal" },
              ]
            : [],
        },
        metaobjectDefinitionByType: {
          id: "pd",
          fieldDefinitions: state.photoFields.map((key) => ({ key })),
        },
      };
    const userErrors = opts.userError ? [{ field: ["x"], message: "nope" }] : [];
    if (query.includes("metafieldsDelete")) {
      calls.push({ name: "metafieldsDelete", vars });
      state.images = state.journal = false;
      return { metafieldsDelete: { userErrors } };
    }
    if (query.includes("metafieldDefinitionDelete")) {
      calls.push({ name: "metafieldDefinitionDelete", vars });
      state.defs = false;
      return { metafieldDefinitionDelete: { userErrors } };
    }
    calls.push({ name: "metaobjectDefinitionUpdate", vars });
    state.photoFields = state.photoFields.filter((k) => !["image_url", "file_type"].includes(k));
    return { metaobjectDefinitionUpdate: { userErrors } };
  };
  return { request, calls };
}

describe("runOldFields", () => {
  it("dry run changes nothing", async () => {
    const { request, calls } = fakeStore();
    const log = vi.fn();
    await runOldFields([], request, log);
    expect(calls).toEqual([]);
    expect(log.mock.calls.join("\n")).toContain("Dry run");
  });

  it("--apply deletes, and a second run finds nothing", async () => {
    const { request, calls } = fakeStore();
    await runOldFields(["--apply"], request, () => {});
    expect(calls.map((c) => c.name)).toEqual([
      "metafieldsDelete",
      "metafieldDefinitionDelete",
      "metafieldDefinitionDelete",
      "metaobjectDefinitionUpdate",
    ]);
    expect(calls[0]!.vars.metafields).toEqual([
      { ownerId: "p1", namespace: "plant", key: "images" },
      { ownerId: "p1", namespace: "plant", key: "journal" },
    ]);
    expect(calls[3]!.vars.definition.fieldDefinitions).toEqual([
      { delete: { key: "image_url" } },
      { delete: { key: "file_type" } },
    ]);
    const log = vi.fn();
    await runOldFields(["--apply"], request, log);
    expect(calls).toHaveLength(4);
    expect(log.mock.calls.join("\n")).toContain("Nothing to delete");
  });

  it("stops before changing anything when a photo has no image", async () => {
    const { request, calls } = fakeStore({ missingImage: true });
    await expect(runOldFields(["--apply"], request, () => {})).rejects.toThrow(/no image file: x/);
    expect(calls).toEqual([]);
  });

  it("throws on userErrors", async () => {
    const { request } = fakeStore({ userError: true });
    await expect(runOldFields(["--apply"], request, () => {})).rejects.toThrow(/metafieldsDelete failed/);
  });

  it("rejects unknown arguments", async () => {
    await expect(runOldFields(["--force"], fakeStore().request, () => {})).rejects.toThrow(/Unknown/);
  });
});

describe("withRetry", () => {
  it("retries throttling, then gives up on other errors", async () => {
    const fn: any = vi
      .fn()
      .mockRejectedValueOnce(new Error("Admin API request returned errors: Throttled"))
      .mockResolvedValueOnce({ ok: 1 });
    const sleep = vi.fn(async () => {});
    expect(await withRetry(fn, sleep)("q")).toEqual({ ok: 1 });
    expect(sleep).toHaveBeenCalledTimes(1);
    const bad: any = vi.fn().mockRejectedValue(new Error("bad query"));
    await expect(withRetry(bad, sleep)("q")).rejects.toThrow("bad query");
    expect(bad).toHaveBeenCalledTimes(1);
  });
});
