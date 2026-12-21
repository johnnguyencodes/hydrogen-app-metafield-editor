// The push engine: content files -> Shopify. Preview unless --apply.
import { stat } from "node:fs/promises";
import { join, normalize } from "node:path";
import {
  createImageFile,
  DeadFileError,
  waitForImage,
} from "../media/upload";
import type { Canonical, GidLookup } from "../mappers/shared";
import { stateLookup } from "../mappers/shared";
import { comparable, diffLines, selectKey } from "./diff";
import { loadContent, type LocalEntity } from "./pushContent";
import {
  APPLY_ORDER,
  deleteMetaobject,
  readOne,
  readRemote,
  updateProduct,
  upsertMetaobject,
  type RemoteEntity,
  type Request,
} from "./pushShopify";
import {
  canonicalHash,
  classify,
  loadState,
  REMOTE_ONLY,
  saveState,
  type Action,
  type EntityState,
  type SyncState,
} from "./state";

export type PushOptions = {
  apply?: boolean;
  force?: boolean;
  adopt?: boolean;
  delete?: boolean;
  only?: string;
  contentRoot?: string;
  statePath?: string;
  /** What a photo's `source` is relative to. */
  mediaRoot?: string;
  /** How long to wait for Shopify to process an upload. */
  uploadTiming?: { pollIntervalMs?: number; timeoutMs?: number };
};

function removedKeys(local: Canonical, remote: Canonical | undefined): string[] {
  if (!remote) return [];
  return Object.keys(comparable(local, remote).fields).filter(
    (key) => local.fields[key] === undefined,
  );
}

// Placeholder for the GID of something this run has not created yet.
const PENDING = "pending:";

type Item = {
  key: string;
  type: string;
  handle: string;
  local?: LocalEntity;
  action: Action | "error";
  /** Canonical from the content file, as of planning. */
  wanted?: Canonical;
  error?: string;
  note?: string;
};

export function parsePushArgs(args: string[]): PushOptions {
  const options: PushOptions = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--apply") options.apply = true;
    else if (arg === "--force") options.force = true;
    else if (arg === "--adopt") options.adopt = true;
    else if (arg === "--delete") options.delete = true;
    else if (arg === "--only") {
      const value = args[++i];
      if (!value || value.startsWith("--")) throw new Error("--only needs a handle");
      options.only = value;
    } else throw new Error(`Unknown argument: ${arg}`);
  }
  return options;
}

type Upload = {
  key: string;
  handle: string;
  path: string;
  alt: string;
  /** Created by an earlier run that never saw it READY. */
  fileId?: string;
};

/**
 * Uploads each photo's file, recording its GID as soon as it exists, so a later
 * failure or timeout never uploads it again. One failed upload does not stop the
 * others.
 */
export async function uploadPendingFiles(
  uploads: Upload[],
  request: Request,
  state: SyncState,
  record: (key: string, entry: EntityState) => Promise<void>,
  log: (line: string) => void,
  timing: PushOptions["uploadTiming"],
): Promise<void> {
  const failed: string[] = [];
  for (const { key, handle, path, alt, fileId } of uploads) {
    const filename = `${handle}.webp`;
    // A photo that is not in Shopify yet gets an entry with no GID.
    const save = (file: EntityState["file"]) => {
      const entry = state.entities[key] ?? { gid: "", localHash: "", remoteHash: "" };
      return record(key, { ...entry, file });
    };
    const create = async () => {
      const id = await createImageFile(request, { path, filename, alt });
      await save({ id });
      return waitForImage(request, id, filename, timing);
    };
    const resume = async (id: string) => {
      try {
        return await waitForImage(request, id, filename, {
          ...timing,
          missingIsDead: true,
        });
      } catch (err) {
        if (!(err instanceof DeadFileError)) throw err;
        log(`${(err as Error).message}; uploading again`);
        await save(undefined);
        return create();
      }
    };
    try {
      await save(await (fileId ? resume(fileId) : create()));
    } catch (err) {
      failed.push(key);
      log(`upload failed ${key} (${path}): ${(err as Error).message}`);
      continue;
    }
    log(`uploaded ${key}`);
  }
  if (failed.length > 0) {
    throw new Error(
      `Upload failed for ${failed.join(", ")}; no metaobjects or products were written.`,
    );
  }
}

/** Why this file cannot be uploaded, if it cannot. */
async function fileProblem({
  handle,
  path,
  fileId,
}: Upload): Promise<string | undefined> {
  if (fileId) return undefined; // only read again if that file turns out dead
  if (!path.endsWith(".webp")) return `${handle}: not a .webp file: ${path}`;
  const found = await stat(path).catch(() => undefined);
  if (!found?.isFile()) return `${handle}: image file not found: ${path}`;
  return undefined;
}

const LABELS: Record<Item["action"], string> = {
  create: "create",
  update: "update",
  skip: "skip",
  "remote-changed": "refuse",
  conflict: "conflict",
  "adopt-needed": "adopt-needed",
  orphan: "orphan",
  error: "error",
};

function formatPlan(items: Item[], remote: Map<string, RemoteEntity>): string {
  if (items.length === 0) return "Nothing to push.";
  const lines: string[] = [];
  for (const type of APPLY_ORDER) {
    const group = items.filter((i) => i.type === type);
    if (group.length === 0) continue;
    lines.push(`\n${type}`);
    for (const item of group) {
      const note = item.error ?? item.note;
      lines.push(
        `  ${LABELS[item.action].padEnd(12)} ${item.handle}${note ? `: ${note}` : ""}`,
      );
      if (["update", "remote-changed", "conflict"].includes(item.action)) {
        lines.push(...diffLines(item.wanted!, remote.get(item.key)?.canonical));
      }
    }
  }
  const counts = new Map<string, number>();
  for (const { action } of items) {
    counts.set(LABELS[action], (counts.get(LABELS[action]) ?? 0) + 1);
  }
  lines.push(`\n${[...counts].map(([label, n]) => `${n} ${label}`).join(", ")}`);
  return lines.join("\n");
}

/** One line of the plan, for callers that want results rather than log text. */
export type PlanEntry = {
  key: string;
  type: string;
  handle: string;
  action:
    | "create"
    | "update"
    | "skip"
    | "refuse"
    | "conflict"
    | "orphan"
    | "adopt-needed"
    | "error";
  note?: string;
  diff?: string[];
};

export type PushResult = { errors: number; plan: PlanEntry[] };

function toPlan(items: Item[], remote: Map<string, RemoteEntity>): PlanEntry[] {
  return items.map((item) => {
    const entry: PlanEntry = {
      key: item.key,
      type: item.type,
      handle: item.handle,
      action: LABELS[item.action] as PlanEntry["action"],
    };
    const note = item.error ?? item.note;
    if (note) entry.note = note;
    if (["update", "remote-changed", "conflict"].includes(item.action)) {
      entry.diff = diffLines(item.wanted!, remote.get(item.key)?.canonical);
    }
    return entry;
  });
}

export async function runPush(
  options: PushOptions,
  request: Request,
  log: (line: string) => void = console.log,
): Promise<PushResult> {
  const { apply = false, force = false, adopt = false } = options;
  const statePath = options.statePath ?? ".sync/state.json";
  const content = loadContent(options.contentRoot);
  const state = await loadState(statePath);

  const stateProducts = Object.keys(state.entities)
    .filter((key) => key.startsWith("product:"))
    .map((key) => key.slice("product:".length));
  const remote = await readRemote(request, [
    ...content.productHandles,
    ...stateProducts,
  ]);

  const locals = new Map(
    content.entities.map((e) => [`${e.type}:${e.handle}`, e]),
  );
  let keys = [
    ...new Set([
      ...locals.keys(),
      ...Object.keys(state.entities),
      // Products nobody has a file for are not push's business.
      ...[...remote.keys()].filter((k) => !k.startsWith("product:")),
    ]),
  ].sort();
  if (options.only !== undefined) keys = [selectKey(keys, options.only, "--only")];

  // Which missing entities this run creates, so references to them can resolve.
  const creating = new Set<string>();
  for (const key of keys) {
    if (!locals.has(key) || remote.has(key) || key.startsWith("product:")) continue;
    if (!state.entities[key]?.gid || force) creating.add(key);
  }
  const fromState = stateLookup(state);
  // Local images that have no file in Shopify: none recorded here, and none
  // already on the photo. Other sources are never uploaded.
  const uploadFor = (key: string): Upload | undefined => {
    const image = locals.get(key)?.image;
    if (!image || !normalize(image.source).startsWith("media/ready/")) return undefined;
    const file = state.entities[key]?.file;
    if (file?.url) return undefined;
    if (remote.get(key)?.canonical.fields.image !== undefined) return undefined;
    return {
      key,
      handle: key.slice("photo:".length),
      path: join(options.mediaRoot ?? ".", image.source),
      alt: image.alt,
      fileId: file?.id,
    };
  };
  const lookup: GidLookup = (key) => {
    if (key.startsWith("photo-file:")) {
      const photo = `photo:${key.slice("photo-file:".length)}`;
      return fromState(key) ?? (uploadFor(photo) ? PENDING + key : undefined);
    }
    return (
      remote.get(key)?.gid ??
      (creating.has(key) ? PENDING + key : fromState(key))
    );
  };

  const items = keys.map((key) => planItem(key, locals.get(key), state, remote, lookup));
  for (const item of items) {
    const upload = uploadFor(item.key);
    const problem = upload && (await fileProblem(upload));
    if (problem) {
      item.action = "error";
      item.error = problem;
    }
  }
  log(formatPlan(items, remote));
  const plan = toPlan(items, remote);
  const errors = items.filter((i) => i.action === "error").length;

  const record = async (key: string, entry: EntityState) => {
    state.entities[key] = { ...state.entities[key], ...entry };
    await saveState(state, statePath);
  };

  if (adopt) {
    for (const item of items.filter((i) => i.action === "adopt-needed")) {
      const found = remote.get(item.key)!;
      let localHash = REMOTE_ONLY;
      if (item.wanted) {
        const same =
          canonicalHash(item.wanted) ===
          canonicalHash(comparable(item.wanted, found.canonical));
        localHash = same ? canonicalHash(item.wanted) : "";
      }
      await record(item.key, {
        gid: found.gid,
        localHash,
        remoteHash: canonicalHash(found.canonical),
      });
      log(`adopted ${item.key}`);
    }
  }

  const writes = items
    .filter(
      (i) =>
        i.action === "create" ||
        i.action === "update" ||
        (force && (i.action === "remote-changed" || i.action === "conflict")),
    )
    .sort((a, b) => APPLY_ORDER.indexOf(a.type) - APPLY_ORDER.indexOf(b.type));

  // Only photos this run writes, so --only and refusals limit uploads too.
  const uploads = writes.flatMap((item) => uploadFor(item.key) ?? []);

  if (!apply) {
    const fresh = uploads.filter((u) => !u.fileId);
    for (const { handle, fileId } of uploads.filter((u) => u.fileId)) {
      log(`would check the earlier upload of ${handle} (${fileId})`);
    }
    if (fresh.length > 0) {
      log(`\nwould upload ${fresh.length} image(s):`);
      for (const { handle, path } of fresh) {
        const { size } = await stat(path);
        log(`  ${handle}  ${path} (${Math.ceil(size / 1024)} KB)`);
      }
    }
    log(
      `\nPreview: nothing was changed in Shopify. Re-run with --apply to write.`,
    );
    return { errors, plan };
  }
  if (errors > 0) {
    log(`\n${errors} error(s): nothing was applied.`);
    return { errors, plan };
  }

  await uploadPendingFiles(
    uploads,
    request,
    state,
    record,
    log,
    options.uploadTiming,
  );

  // An entity that points at something created later (a photo and its new
  // lens) is written without that field, then written again at the end.
  const deferred: Item[] = [];
  const write = async (item: Item) => {
    const wanted = item.local!.canonical(lookup);
    const ready: Canonical = {
      ...wanted,
      fields: Object.fromEntries(
        Object.entries(wanted.fields).filter(([, v]) => !v.includes(PENDING)),
      ),
    };
    const complete =
      Object.keys(ready.fields).length === Object.keys(wanted.fields).length;
    const before = remote.get(item.key);
    const clear = removedKeys(wanted, before?.canonical);
    let gid: string;
    if (item.type === "product") {
      gid = before!.gid;
      await updateProduct(request, ready, gid, clear);
    } else {
      gid = await upsertMetaobject(request, ready, clear);
    }
    const stored = await readOne(request, item.type, gid);
    const kept = clear.filter((key) => stored.canonical.fields[key] !== undefined);
    if (kept.length > 0) {
      throw new Error(`${item.key}: Shopify did not clear ${kept.join(", ")}`);
    }
    remote.set(item.key, stored);
    creating.delete(item.key);
    await record(item.key, {
      gid,
      // "" never matches, so an interrupted run shows this as an update.
      localHash: complete ? canonicalHash(wanted) : "",
      remoteHash: canonicalHash(stored.canonical),
    });
    log(`${complete ? "applied" : "applied (references pending)"} ${item.key}`);
    if (!complete) deferred.push(item);
  };

  for (const item of writes) await write(item);
  for (const item of deferred.splice(0)) await write(item);
  if (deferred.length > 0) {
    throw new Error(
      `Unresolved references: ${deferred.map((i) => i.key).join(", ")}`,
    );
  }

  if (options.delete) {
    const orphans = items
      .filter((i) => i.action === "orphan")
      .sort((a, b) => APPLY_ORDER.indexOf(b.type) - APPLY_ORDER.indexOf(a.type));
    for (const item of orphans) {
      if (item.type === "product") {
        log(`refused to delete ${item.key}: push never deletes products`);
        continue;
      }
      const found = remote.get(item.key);
      const entry = state.entities[item.key];
      if (found) {
        if (canonicalHash(found.canonical) !== entry.remoteHash && !force) {
          log(`refused to delete ${item.key}: admin changed; use --force`);
          continue;
        }
        await deleteMetaobject(request, found.gid);
      }
      delete state.entities[item.key];
      await saveState(state, statePath);
      log(`deleted ${item.key}`);
    }
  }

  log("\nDone.");
  return { errors, plan };
}

function planItem(
  key: string,
  local: LocalEntity | undefined,
  state: SyncState,
  remote: Map<string, RemoteEntity>,
  lookup: GidLookup,
): Item {
  const colon = key.indexOf(":");
  const item: Item = {
    key,
    type: key.slice(0, colon),
    handle: key.slice(colon + 1),
    local,
    action: "skip",
  };
  const stored = state.entities[key];
  // No GID: only the photo's file is uploaded, the entity itself never synced.
  const entry = stored?.gid ? stored : undefined;
  const found = remote.get(key);

  if (!local) {
    if (stored && !entry && !found) {
      item.note = "file uploaded, no content file";
    } else if (entry?.localHash === REMOTE_ONLY) {
      item.note = "no content file (adopted from admin)";
    } else if (entry) {
      item.action = "orphan";
      item.note =
        item.type === "product"
          ? "content file removed; push never deletes products"
          : "content file removed; --apply --delete removes it";
    } else {
      item.action = "adopt-needed";
      item.note = "in Shopify, no content file";
    }
    return item;
  }

  if (item.type === "product" && !found) {
    item.action = "error";
    item.error = "no product with this handle (push never creates products)";
    return item;
  }

  try {
    item.wanted = local.canonical(lookup);
  } catch (err) {
    item.action = "error";
    item.error = (err as Error).message;
    return item;
  }
  item.action = classify({
    localHash: canonicalHash(item.wanted),
    remoteHash: found ? canonicalHash(found.canonical) : null,
    state: entry,
    remoteExists: found !== undefined,
  });
  if (item.action === "remote-changed") item.note = "admin changed; run pull";
  if (item.action === "conflict") item.note = "file and admin both changed";
  if (item.action === "adopt-needed") item.note = "in Shopify, not in state; use --adopt";
  return item;
}
