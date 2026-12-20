import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Request } from "../sync/pushShopify";
import { uploadImage } from "./upload";

const FILE_ID = "gid://shopify/MediaImage/123";
const TARGET_URL = "https://staged.example.com/upload";
const RESOURCE_URL = "https://cdn.shopify.com/tmp/staged.webp";
const CONTENT = Buffer.from("webp-bytes");

type UserError = { field: string[] | null; message: string };
type NodeResponse = {
  fileStatus: string;
  fileErrors?: { code: string; message: string }[] | null;
  image?: { url: string; width: number; height: number } | null;
};

type FakeClientOptions = {
  stagedUserErrors?: UserError[];
  fileUserErrors?: UserError[];
  nodeResponses?: NodeResponse[];
};

function fakeClient(options: FakeClientOptions = {}) {
  const calls: { query: string; variables: Record<string, unknown> }[] = [];
  let nodeCalls = 0;
  const request = (async (
    query: string,
    variables: Record<string, unknown> = {},
  ) => {
    calls.push({ query, variables });
    const [, name] = /^\s*(?:query|mutation)\s+(\w+)/.exec(query)!;
    switch (name) {
      case "pushStagedUpload":
        return {
          stagedUploadsCreate: {
            stagedTargets: [
              {
                url: TARGET_URL,
                resourceUrl: RESOURCE_URL,
                parameters: [
                  { name: "key", value: "abc123" },
                  { name: "Content-Type", value: "image/webp" },
                ],
              },
            ],
            userErrors: options.stagedUserErrors ?? [],
          },
        };
      case "pushFileCreate":
        return {
          fileCreate: {
            files: [{ id: FILE_ID }],
            userErrors: options.fileUserErrors ?? [],
          },
        };
      case "pushFileNode": {
        const responses = options.nodeResponses;
        const response = responses
          ? responses[Math.min(nodeCalls, responses.length - 1)]
          : undefined;
        nodeCalls += 1;
        return { node: response ?? null };
      }
      default:
        throw new Error(`unexpected query: ${name}`);
    }
  }) as Request;
  return { request, calls };
}

describe("uploadImage", () => {
  let dir: string;
  let path: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "upload-test-"));
    path = join(dir, "plant.webp");
    await writeFile(path, CONTENT);
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await rm(dir, { recursive: true, force: true });
  });

  it("uploads the file, polls PROCESSING then READY, and returns the image", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal("fetch", fetchMock);
    const { request, calls } = fakeClient({
      nodeResponses: [
        { fileStatus: "PROCESSING", image: null },
        {
          fileStatus: "READY",
          image: { url: "https://cdn.shopify.com/x.png", width: 100, height: 200 },
        },
      ],
    });

    const result = await uploadImage(
      request,
      { path, filename: "plant.webp", alt: "A fern" },
      { pollIntervalMs: 1, timeoutMs: 1000 },
    );

    expect(result).toEqual({
      id: FILE_ID,
      url: "https://cdn.shopify.com/x.png",
      width: 100,
      height: 200,
    });

    expect(calls[0].query).toMatch(/^mutation pushStagedUpload\(/);
    expect(calls[0].variables).toEqual({
      input: [
        {
          resource: "IMAGE",
          httpMethod: "POST",
          mimeType: "image/webp",
          filename: "plant.webp",
          fileSize: String(CONTENT.length),
        },
      ],
    });
    expect(calls[1].query).toMatch(/^mutation pushFileCreate\(/);
    expect(calls[1].variables).toEqual({
      files: [
        {
          originalSource: RESOURCE_URL,
          alt: "A fern",
          filename: "plant.webp",
          contentType: "IMAGE",
        },
      ],
    });
    expect(calls.length).toBe(4);
    expect(calls[2].query).toMatch(/^query pushFileNode\(/);
    expect(calls[2].variables).toEqual({ id: FILE_ID });
    expect(calls[3].query).toMatch(/^query pushFileNode\(/);
    expect(calls[3].variables).toEqual({ id: FILE_ID });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(TARGET_URL);
    expect(init.method).toBe("POST");
    expect(init.headers).toBeUndefined();

    const form = init.body as FormData;
    const names = [...form.keys()];
    expect(names).toEqual(["key", "Content-Type", "file"]);
    expect(form.get("key")).toBe("abc123");
    expect(form.get("Content-Type")).toBe("image/webp");
    const fileEntry = form.get("file") as File;
    expect(fileEntry.name).toBe("plant.webp");
    expect(fileEntry.size).toBe(CONTENT.length);
  });

  it("throws when stagedUploadsCreate returns userErrors", async () => {
    vi.stubGlobal("fetch", vi.fn());
    const { request } = fakeClient({
      stagedUserErrors: [{ field: ["file"], message: "blank" }],
    });

    await expect(
      uploadImage(request, { path, filename: "plant.webp", alt: "A fern" }),
    ).rejects.toThrow("plant.webp");
  });

  it("throws when fileCreate returns userErrors", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal("fetch", fetchMock);
    const { request } = fakeClient({
      fileUserErrors: [{ field: ["alt"], message: "too long" }],
    });

    await expect(
      uploadImage(request, { path, filename: "plant.webp", alt: "A fern" }),
    ).rejects.toThrow("plant.webp");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("throws with the fileErrors messages when the file FAILS", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, status: 200 }));
    const { request } = fakeClient({
      nodeResponses: [
        {
          fileStatus: "FAILED",
          fileErrors: [
            { code: "GENERIC", message: "Image is too small" },
            { code: "BLANK", message: "Alt text is blank" },
          ],
        },
      ],
    });

    await expect(
      uploadImage(request, { path, filename: "plant.webp", alt: "A fern" }),
    ).rejects.toThrow(/plant\.webp.*Image is too small.*Alt text is blank/s);
  });

  it("throws a timeout error containing the file id when READY never arrives", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, status: 200 }));
    const { request } = fakeClient({
      nodeResponses: [{ fileStatus: "PROCESSING", image: null }],
    });

    const promise = uploadImage(
      request,
      { path, filename: "plant.webp", alt: "A fern" },
      { pollIntervalMs: 5, timeoutMs: 30 },
    );
    await expect(promise).rejects.toThrow("plant.webp");
    await expect(promise).rejects.toThrow(FILE_ID);
  });
});