import type { adminRequest } from "../../src/lib/admin";
import type { Photo } from "../../src/content/photos";
import type { SyncState } from "../../src/sync/state";
import { stripQuery } from "./format";

export type RemoteFile = { id: string; url: string };

type Request = typeof adminRequest;

type FilesPage = {
  files: {
    nodes: ({ id: string; image?: { url?: string } } | null)[];
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
  };
};

const FILES_QUERY = `
  query Files($after: String) {
    files(first: 250, after: $after) {
      nodes {
        id
        ... on MediaImage {
          image { url }
        }
      }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

export async function fetchFiles(request: Request): Promise<RemoteFile[]> {
  const out: RemoteFile[] = [];
  let after: string | null = null;
  for (;;) {
    const data: FilesPage = await request<FilesPage>(FILES_QUERY, { after });
    for (const node of data.files.nodes) {
      if (node === null) continue;
      const url = node.image?.url;
      if (typeof node.id === "string" && typeof url === "string") {
        out.push({ id: node.id, url });
      }
    }
    if (!data.files.pageInfo.hasNextPage) break;
    after = data.files.pageInfo.endCursor;
  }
  return out;
}

export function seedFileIds(
  state: SyncState,
  photos: Photo[],
  files: RemoteFile[],
): { state: SyncState; matched: string[]; unmatched: string[] } {
  const idByStrippedUrl = new Map<string, string>();
  for (const file of files) {
    const stripped = stripQuery(file.url);
    const existing = idByStrippedUrl.get(stripped);
    if (existing === undefined || file.id < existing) {
      idByStrippedUrl.set(stripped, file.id);
    }
  }

  const entities: SyncState["entities"] = { ...state.entities };
  const matched: string[] = [];
  const unmatched: string[] = [];

  for (const photo of photos) {
    const stripped = stripQuery(photo.source);
    const id = idByStrippedUrl.get(stripped);
    if (id === undefined) {
      unmatched.push(photo.handle);
      continue;
    }
    matched.push(photo.handle);
    const key = `photo:${photo.handle}`;
    const base = entities[key] ?? { gid: "", localHash: "", remoteHash: "" };
    entities[key] = { ...base, file: { id, url: stripped } };
  }

  return { state: { version: 1, entities }, matched, unmatched };
}