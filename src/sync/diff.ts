// Comparing content files with Shopify, shared by push and pull.
import type { Canonical } from "../mappers/shared";

// Fields push never empties: a photo without an uploaded file keeps whatever
// image it has, and a product has no "no status".
const NEVER_CLEARED: Record<string, string[]> = {
  photo: ["image"],
  product: ["status"],
};

/** The remote canonical without the fields that this local file leaves alone. */
export function comparable(local: Canonical, remote: Canonical): Canonical {
  const fields = { ...remote.fields };
  for (const key of NEVER_CLEARED[local.type] ?? []) {
    if (local.fields[key] === undefined) delete fields[key];
  }
  return { ...remote, fields };
}

export function short(value: string | undefined): string {
  if (value === undefined) return "(none)";
  const text = JSON.stringify(value);
  return text.length > 100
    ? `${text.slice(0, 100)}… (${value.length} chars)`
    : text;
}

export function diffLines(
  local: Canonical,
  remote: Canonical | undefined,
  labels: [string, string] = ["local", "remote"],
): string[] {
  if (!remote) return ["      (deleted in Shopify)"];
  const other = comparable(local, remote).fields;
  const keys = [
    ...new Set([...Object.keys(local.fields), ...Object.keys(other)]),
  ];
  const lines = keys
    .filter((key) => local.fields[key] !== other[key])
    .sort()
    .map(
      (key) =>
        `      ${key}: ${labels[0]} ${short(local.fields[key])} | ${labels[1]} ${short(other[key])}`,
    );
  if (local.status !== remote.status) {
    lines.push(
      `      status: ${labels[0]} ${short(local.status)} | ${labels[1]} ${short(remote.status)}`,
    );
  }
  return lines;
}

/** The one "<type>:<handle>" key that `value` (a handle or a key) names. */
export function selectKey(keys: string[], value: string, flag: string): string {
  const matches = keys.filter((k) => k === value || k.endsWith(`:${value}`));
  if (matches.length === 0)
    throw new Error(`${flag}: nothing called "${value}"`);
  if (matches.length > 1) {
    throw new Error(
      `${flag}: "${value}" is ambiguous, use one of ${matches.join(", ")}`,
    );
  }
  return matches[0];
}
