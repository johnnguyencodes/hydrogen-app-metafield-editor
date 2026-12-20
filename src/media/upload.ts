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

type Timing = { pollIntervalMs?: number; timeoutMs?: number };

/** Shopify says this file will never be usable: it FAILED, or it is gone. */
export class DeadFileError extends Error {}

export async function uploadImage(
  client: Request,
  input: { path: string; filename: string; alt: string },
  options?: Timing,
): Promise<UploadedFile> {
  const id = await createImageFile(client, input);
  return waitForImage(client, id, input.filename, options);
}

/** Uploads the bytes and creates the file. Returns its GID before it is READY. */
export async function createImageFile(
  client: Request,
  input: { path: string; filename: string; alt: string },
): Promise<string> {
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

  return file.id;
}

/**
 * Polls a created file until it is READY. `missingIsDead`: a file created in an
 * earlier run that no longer resolves was deleted; a brand new one may just not
 * resolve yet.
 */
export async function waitForImage(
  client: Request,
  id: string,
  filename: string,
  options?: Timing & { missingIsDead?: boolean },
): Promise<UploadedFile> {
  const pollIntervalMs = options?.pollIntervalMs ?? 1000;
  const timeoutMs = options?.timeoutMs ?? 60000;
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
      { id },
    );
    const node = polled.node;
    if (node?.fileStatus === "READY" && node.image) {
      return {
        id,
        url: node.image.url,
        width: node.image.width,
        height: node.image.height,
      };
    }
    if (node?.fileStatus === "FAILED") {
      const messages = (node.fileErrors ?? []).map((e) => e.message);
      throw new DeadFileError(
        `Upload of ${filename} failed on Shopify: ${messages.join("; ")}`,
      );
    }
    if (!node && options?.missingIsDead) {
      throw new DeadFileError(`${filename}: file ${id} is not in Shopify`);
    }
    if (Date.now() - startedAt >= timeoutMs) {
      throw new Error(
        `Timed out after ${timeoutMs}ms waiting for ${filename} (id ${id})`,
      );
    }
    await sleep(pollIntervalMs);
  }
}
