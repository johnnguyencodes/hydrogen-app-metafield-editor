// Plumbing shared by the mappers. Each mapper turns a parsed content entity, or
// the matching remote Shopify node, into the same Canonical shape, so that
// canonicalHash() can compare the two.
import { GEAR_TYPES } from "../../schema/definitions";
import type { SyncState } from "../sync/state";

export type Canonical = {
  type: string;
  handle: string;
  /** Managed field key -> the exact string Shopify stores. Never "". */
  fields: Record<string, string>;
  /**
   * Publishable metaobject types only (post): ACTIVE shows on the storefront,
   * DRAFT is hidden. Part of the hash, so a status flip is an update.
   */
  status?: MetaobjectStatus;
};

export type MetaobjectStatus = "ACTIVE" | "DRAFT";

/** state key ("<type>:<handle>") -> GID, backed by .sync/state.json. */
export type GidLookup = (stateKey: string) => string | undefined;

export type MetaobjectNode = {
  handle: string;
  type: string;
  fields: { key: string; value: string | null }[];
  /** Only read back for types whose fragment asks for it. */
  capabilities?: { publishable?: { status: MetaobjectStatus } | null } | null;
};

export type MetaobjectInput = {
  handle: { type: string; handle: string };
  metaobject: {
    fields: { key: string; value: string }[];
    capabilities?: { publishable: { status: MetaobjectStatus } };
  };
};

/**
 * Drops absent and blank values, and trims the rest. Used for local and remote
 * data alike, so a trailing newline can never make their hashes differ.
 */
export function compactFields(
  fields: Record<string, string | number | null | undefined>,
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(fields)) {
    const text = value === undefined || value === null ? "" : String(value).trim();
    if (text !== "") result[key] = text;
  }
  return result;
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value === null || typeof value !== "object") return value;
  const record = value as Record<string, unknown>;
  return Object.fromEntries(
    Object.keys(record)
      .sort()
      .map((key) => [key, sortKeys(record[key])]),
  );
}

/** JSON with sorted object keys; array order is kept. */
export function stableJson(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

/** A list field or json list: undefined when empty, so it gets omitted. */
export function jsonList(items: readonly unknown[]): string | undefined {
  return items.length === 0 ? undefined : stableJson(items);
}

/** Re-serialises a remote json/list value the way stableJson writes it. */
export function normalizeJson(value: string | null | undefined): string | undefined {
  if (value === null || value === undefined || value.trim() === "") return undefined;
  const parsed: unknown = JSON.parse(value);
  return Array.isArray(parsed) ? jsonList(parsed) : stableJson(parsed);
}

/**
 * GID of `<type>:<handle>`. `entity` and `field` only feed the error message.
 */
export function requireGid(
  lookup: GidLookup,
  type: string,
  handle: string,
  entity: string,
  field: string,
): string {
  const gid = lookup(`${type}:${handle}`);
  if (gid) return gid;
  throw new Error(`${entity}: ${field}: no GID for ${type} "${handle}"`);
}

/**
 * Like requireGid for gear references, but says so when the handle exists as a
 * different gear type (a typo such as a camera body listed as the film format).
 */
export function requireGearGid(
  lookup: GidLookup,
  type: (typeof GEAR_TYPES)[number],
  handle: string,
  entity: string,
  field: string,
): string {
  if (!lookup(`${type}:${handle}`)) {
    const other = GEAR_TYPES.find((t) => t !== type && lookup(`${t}:${handle}`));
    if (other) {
      throw new Error(
        `${entity}: ${field}: ${handle} is a ${other}, not a ${type}`,
      );
    }
  }
  return requireGid(lookup, type, handle, entity, field);
}

export function metaobjectInput({
  type,
  handle,
  fields,
  status,
}: Canonical): MetaobjectInput {
  return {
    handle: { type, handle },
    metaobject: {
      fields: Object.entries(fields).map(([key, value]) => ({ key, value })),
      ...(status && { capabilities: { publishable: { status } } }),
    },
  };
}

export function metaobjectFragment(name: string, publishable = false): string {
  return `fragment ${name} on Metaobject {
  handle
  type
  fields { key value }${publishable ? "\n  capabilities { publishable { status } }" : ""}
}`;
}

/**
 * Keeps only the managed keys of a remote metaobject. `jsonKeys` are json and
 * list fields, which are re-serialised to match the local form.
 */
export function metaobjectCanonical(
  node: MetaobjectNode,
  managedKeys: readonly string[],
  jsonKeys: readonly string[] = [],
): Canonical {
  const remote = new Map(node.fields.map((f) => [f.key, f.value]));
  const status = node.capabilities?.publishable?.status;
  return {
    type: node.type,
    handle: node.handle,
    ...(status && { status }),
    fields: compactFields(
      Object.fromEntries(
        managedKeys.map((key) => [
          key,
          jsonKeys.includes(key) ? normalizeJson(remote.get(key)) : remote.get(key),
        ]),
      ),
    ),
  };
}

/**
 * GidLookup over the sync state. "photo-file:<handle>" answers with the uploaded
 * image's file GID, which lives on the photo's state entry. A file not yet seen
 * READY (no url) is not answered.
 */
export function stateLookup(state: SyncState): GidLookup {
  return (key) => {
    if (!key.startsWith("photo-file:")) {
      return state.entities[key]?.gid || undefined; // "": only the file is uploaded
    }
    const file = state.entities[`photo:${key.slice("photo-file:".length)}`]?.file;
    return file?.url ? file.id : undefined;
  };
}
