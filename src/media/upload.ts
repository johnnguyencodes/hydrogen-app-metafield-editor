import { readFile } from "node:fs/promises";
import { assertNoUserErrors } from "../lib/admin";
import type { Request } from "../sync/pushShopify";

export type UploadedFile = {
  id: string;
  url: string;
  width: number;
  height: number;
};

type UserError = { field: string[] | null; message: string };

type StagedTarget = {
  url: string;
  resourceUrl: string;
  parameters: { name: string; value: string }[];
};

type MediaImageNode = {
  fileStatus: string;
  fileErrors: { code: string; message: string; details: string[] | null }[] | null;
  image: { url: string; width: number; height: number } | null;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function uploadImage(
  client: Request,
  input: { path: string; filename: string; alt: string },
  options?: { pollIntervalMs?: number; timeoutMs?: number },
): Promise<UploadedFile> {
  const pollIntervalMs = options?.pollIntervalMs ?? 1000;
  const timeoutMs = options?.timeoutMs ?? 60000;
  const { filename } = input;

  const bytes = await readFile(input.path);

  const staged = await client<{
    stagedUploadsCreate: {
      stagedTargets: StagedTarget[];
      userErrors: UserError[];
    };
  }>(
    `mutation pushStagedUpload($input: [StagedUploadInput!]!) {
      stagedUploadsCreate(input: $input) {
        stagedTargets { url resourceUrl parameters { name value } }
        userErrors { field message }
      }
    }`,
    {
      input: [
        {
          resource: "IMAGE",
          httpMethod: "POST",
          mimeType: "image/webp",
          filename,
          fileSize: String(bytes.length),
        },
      ],
    },
  );
  assertNoUserErrors(
    staged.stagedUploadsCreate,
    `stagedUploadsCreate ${filename}`,
  );
  const target = staged.stagedUploadsCreate.stagedTargets[0];
  if (!target) {
    throw new Error(`stagedUploadsCreate ${filename} returned no staged target`);
  }

  const form = new FormData();
  for (const parameter of target.parameters) {
    form.append(parameter.name, parameter.value);
  }
  form.append("file", new Blob([bytes], { type: "image/webp" }), filename);

  const response = await fetch(target.url, { method: "POST", body: form });
  if (!response.ok) {
    throw new Error(
      `Staged upload of ${filename} failed: HTTP ${response.status}`,
    );
  }

  const created = await client<{
    fileCreate: { files: { id: string }[]; userErrors: UserError[] };
  }>(
    `mutation pushFileCreate($files: [FileCreateInput!]!) {
      fileCreate(files: $files) {
        files { id }
        userErrors { field message }
      }
    }`,
    {
      files: [
        {
          originalSource: target.resourceUrl,
          alt: input.alt,
          filename,
          contentType: "IMAGE",
        },
      ],
    },
  );
  assertNoUserErrors(created.fileCreate, `fileCreate ${filename}`);
  const file = created.fileCreate.files[0];
  if (!file) throw new Error(`fileCreate ${filename} returned no file`);

  const startedAt = Date.now();
  for (;;) {
    const polled = await client<{ node: MediaImageNode | null }>(
      `query pushFileNode($id: ID!) {
        node(id: $id) {
          ... on MediaImage {
            fileStatus
            fileErrors { code message details }
            image { url width height }
          }
        }
      }`,
      { id: file.id },
    );
    const node = polled.node;
    if (node?.fileStatus === "READY" && node.image) {
      return {
        id: file.id,
        url: node.image.url,
        width: node.image.width,
        height: node.image.height,
      };
    }
    if (node?.fileStatus === "FAILED") {
      const messages = (node.fileErrors ?? []).map((e) => e.message);
      throw new Error(
        `Upload of ${filename} failed on Shopify: ${messages.join("; ")}`,
      );
    }
    if (Date.now() - startedAt >= timeoutMs) {
      throw new Error(
        `Timed out after ${timeoutMs}ms waiting for ${filename} (id ${file.id})`,
      );
    }
    await sleep(pollIntervalMs);
  }
}