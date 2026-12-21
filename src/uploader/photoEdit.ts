import { isMap, isScalar, parseDocument, stringify, type Node } from "yaml";
import type { PhotoPatch } from "./galleryTypes";

/**
 * Sets top-level frontmatter keys of a photo file. The text is spliced, not
 * re-serialized: every other byte (other keys, key order, quoting like
 * iso: "200", the markdown body) stays exactly as it was. Keys are applied one
 * at a time, re-parsing after each splice.
 */
export function editPhotoFile(source: string, patch: PhotoPatch): string {
  let text = source;
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    text = value === "" && REMOVABLE.has(key) ? removeKey(text, key) : setKey(text, key, value);
  }
  return text === source ? source : text;
}

/** Keys where an empty value in a patch means "remove it from the file". */
const REMOVABLE = new Set(["aperture", "shutter"]);

function removeKey(source: string, key: string): string {
  const open = /^\uFEFF?---[ \t]*\r?\n/.exec(source);
  if (!open) throw new Error("no frontmatter");
  const start = open[0].length;
  const close = /^---[ \t]*\r?$/m.exec(source.slice(start));
  if (!close) throw new Error("frontmatter is not closed");
  const yaml = source.slice(start, start + close.index);
  const doc = parseDocument(yaml);
  if (doc.errors.length > 0 || !isMap(doc.contents)) {
    throw new Error("frontmatter is not a valid YAML map");
  }
  const pair = doc.contents.items.find((p) => isScalar(p.key) && p.key.value === key);
  if (!pair) return source;
  const from = (pair.key as Node).range![0];
  const node = pair.value as Node | null | undefined;
  const to = node?.range && node.range[1] > node.range[0] ? node.range[1] : (pair.key as Node).range![1];
  let end = lineEnd(yaml, to);
  if (yaml[end] === "\n") end += 1;
  return source.slice(0, start + from) + source.slice(start + end);
}

function setKey(source: string, key: string, value: string): string {
  const open = /^\uFEFF?---[ \t]*\r?\n/.exec(source);
  if (!open) throw new Error("no frontmatter");
  const start = open[0].length;
  const close = /^---[ \t]*\r?$/m.exec(source.slice(start));
  if (!close) throw new Error("frontmatter is not closed");
  const yaml = source.slice(start, start + close.index);
  const eol = open[0].endsWith("\r\n") ? "\r\n" : "\n";

  const doc = parseDocument(yaml);
  if (doc.errors.length > 0 || !isMap(doc.contents)) {
    throw new Error("frontmatter is not a valid YAML map");
  }
  const pair = doc.contents.items.find(
    (p) => isScalar(p.key) && p.key.value === key,
  );

  // The repo's format: plain for simple text, quoted when needed, alt: "" for
  // empty. lineWidth: 0 keeps values on one line.
  const written = stringify({ [key]: value }, { lineWidth: 0 }).replace(/\n$/, "");

  if (!pair) return insertBeforeClose(source, start + close.index, written, eol);

  const node = pair.value as Node | null | undefined;
  const range = node?.range;
  // A null/empty value has no text of its own; replace to the end of the key line.
  const valueEnd =
    range && range[1] > range[0] ? range[1] : lineEnd(yaml, (pair.key as Node).range![1]);
  return source.slice(0, start + (pair.key as Node).range![0]) + written + source.slice(start + valueEnd);
}

function insertBeforeClose(source: string, at: number, written: string, eol: string): string {
  return source.slice(0, at) + written + eol + source.slice(at);
}

function lineEnd(yaml: string, after: number): number {
  const nl = yaml.indexOf("\n", after);
  return nl === -1 ? yaml.length : nl;
}