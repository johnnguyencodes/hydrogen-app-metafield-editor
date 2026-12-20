// The push engine: content files -> Shopify. Preview unless --apply.
import type { Canonical, GidLookup } from "../mappers/shared";
import { stateLookup } from "../mappers/shared";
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
};

/** state.localHash of an adopted entry that has never had a content file. */
const REMOTE_ONLY = "remote-only";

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

/**
 * Uploads the files of photos that have no file GID yet, recording them in
 * `state`. TODO(P3, task 30): implement. Until then such photos are pushed
 * without `image`.
 */
export async function uploadPendingFiles(_state: SyncState): Promise<void> {}

// Fields push never empties: a photo without an uploaded file keeps whatever
// image it has, and a product has no "no status".
const NEVER_CLEARED: Record<string, string[]> = {
  photo: ["image"],
  product: ["status"],
};

/** The remote canonical without the fields that this local file leaves alone. */
function comparable(local: Canonical, remote: Canonical): Canonical {
  const fields = { ...remote.fields };
  for (const key of NEVER_CLEARED[local.type] ?? []) {
    if (local.fields[key] === undefined) delete fields[key];
  }
  return { ...remote, fields };
}

function removedKeys(local: Canonical, remote: Canonical | undefined): string[] {
  if (!remote) return [];
  return Object.keys(comparable(local, remote).fields).filter(
    (key) => local.fields[key] === undefined,
  );
}

function short(value: string | undefined): string {
  if (value === undefined) return "(none)";
  const text = JSON.stringify(value);
  return text.length > 100 ? `${text.slice(0, 100)}… (${value.length} chars)` : text;
}

function diffLines(local: Canonical, remote: Canonical | undefined): string[] {
  if (!remote) return ["      (deleted in Shopify)"];
  const other = comparable(local, remote).fields;
  const keys = [...new Set([...Object.keys(local.fields), ...Object.keys(other)])];
  return keys
    .filter((key) => local.fields[key] !== other[key])
    .sort()
    .map(
      (key) =>
        `      ${key}: local ${short(local.fields[key])} | remote ${short(other[key])}`,
    );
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

function selectOnly(keys: string[], only: string): string {
  const matches = keys.filter((k) => k === only || k.endsWith(`:${only}`));
  if (matches.length === 0) throw new Error(`--only: nothing called "${only}"`);
  if (matches.length > 1) {
    throw new Error(`--only: "${only}" is ambiguous, use one of ${matches.join(", ")}`);
  }
  return matches[0];
}

export async function runPush(
  options: PushOptions,
  request: Request,
  log: (line: string) => void = console.log,
): Promise<{ errors: number }> {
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
  if (options.only !== undefined) keys = [selectOnly(keys, options.only)];

  // Which missing entities this run creates, so references to them can resolve.
  const creating = new Set<string>();
  for (const key of keys) {
    if (!locals.has(key) || remote.has(key) || key.startsWith("product:")) continue;
    if (!state.entities[key] || force) creating.add(key);
  }
  const fromState = stateLookup(state);
  const lookup: GidLookup = (key) => {
    if (key.startsWith("photo-file:")) return fromState(key);
    return (
      remote.get(key)?.gid ??
      (creating.has(key) ? PENDING + key : fromState(key))
    );
  };

  const items = keys.map((key) => planItem(key, locals.get(key), state, remote, lookup));
  log(formatPlan(items, remote));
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

  if (!apply) {
    log(
      `\nPreview: nothing was changed in Shopify. Re-run with --apply to write.`,
    );
    return { errors };
  }
  if (errors > 0) {
    log(`\n${errors} error(s): nothing was applied.`);
    return { errors };
  }

  await uploadPendingFiles(state);

  const writes = items
    .filter(
      (i) =>
        i.action === "create" ||
        i.action === "update" ||
        (force && (i.action === "remote-changed" || i.action === "conflict")),
    )
    .sort((a, b) => APPLY_ORDER.indexOf(a.type) - APPLY_ORDER.indexOf(b.type));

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
  return { errors };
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
  const entry = state.entities[key];
  const found = remote.get(key);

  if (!local) {
    if (entry?.localHash === REMOTE_ONLY) {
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
