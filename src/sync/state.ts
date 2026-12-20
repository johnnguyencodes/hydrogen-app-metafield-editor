import { createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export type EntityState = {
  gid: string;
  localHash: string;
  remoteHash: string;
  /** No url yet: the file was created but has not been seen READY. */
  file?: { id: string; url?: string; width?: number; height?: number };
};

export type SyncState = { version: 1; entities: Record<string, EntityState> };

/** localHash of an adopted entry that has never had a content file. */
export const REMOTE_ONLY = "remote-only";

export type Action =
  | "skip"
  | "create"
  | "update"
  | "remote-changed"
  | "conflict"
  | "adopt-needed"
  | "orphan";

function byKey(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export async function loadState(
  path = ".sync/state.json"
): Promise<SyncState> {
  let raw: string;
  try {
    raw = await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { version: 1, entities: {} };
    }
    throw error;
  }
  try {
    return JSON.parse(raw) as SyncState;
  } catch {
    throw new Error(`Failed to parse sync state at ${path}`);
  }
}

export async function saveState(
  state: SyncState,
  path = ".sync/state.json"
): Promise<void> {
  const sorted: SyncState = {
    version: state.version,
    entities: Object.fromEntries(
      Object.entries(state.entities).sort(([a], [b]) => byKey(a, b))
    ),
  };
  const contents = JSON.stringify(sorted, null, 2) + "\n";
  const dir = dirname(path);
  await mkdir(dir, { recursive: true });
  const tmpPath = join(dir, `.state-${randomBytes(8).toString("hex")}.tmp`);
  try {
    await writeFile(tmpPath, contents);
    await rename(tmpPath, path);
  } catch (error) {
    await rm(tmpPath, { force: true }).catch(() => undefined);
    throw error;
  }
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.entries(record)
        .sort(([a], [b]) => byKey(a, b))
        .map(([key, val]) => [key, canonicalize(val)])
    );
  }
  return value;
}

export function canonicalHash(obj: unknown): string {
  const parsed: unknown = JSON.parse(JSON.stringify(obj));
  const canonical = JSON.stringify(canonicalize(parsed));
  return createHash("sha256").update(canonical).digest("hex");
}

export function classify(input: {
  localHash: string | null;
  remoteHash: string | null;
  state: EntityState | undefined;
  remoteExists: boolean;
}): Action {
  const { localHash, remoteHash, state, remoteExists } = input;

  if (localHash === null) {
    return state !== undefined ? "orphan" : "skip";
  }
  if (state === undefined) {
    return remoteExists ? "adopt-needed" : "create";
  }

  const localChanged = localHash !== state.localHash;
  const remoteChanged =
    !remoteExists || (remoteHash !== null && remoteHash !== state.remoteHash);

  if (localChanged && remoteChanged) return "conflict";
  if (remoteChanged) return "remote-changed";
  if (localChanged) return "update";
  return "skip";
}
