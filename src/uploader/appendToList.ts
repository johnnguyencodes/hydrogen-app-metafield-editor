import { isMap, isScalar, isSeq, parseDocument, type Node } from "yaml";

/**
 * Appends values to a top-level frontmatter list of a markdown file. The text is
 * spliced, not re-serialized, so every other byte stays as it was. Values must be
 * handles (no YAML quoting needed); ones already listed are not added again.
 */
export function appendToList(source: string, key: string, values: string[]): string {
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
  const node = pair?.value as Node | null | undefined;
  const present = isSeq(node) ? node.items.map((i) => (isScalar(i) ? i.value : i)) : [];
  const added = [...new Set(values)].filter((v) => !present.includes(v));
  if (added.length === 0) return source;

  const splice = (from: number, to: number, text: string): string =>
    source.slice(0, start + from) + text + source.slice(start + to);
  const flow = `[${added.join(", ")}]`;

  if (!pair) {
    return splice(yaml.length, yaml.length, `${key}: ${flow}${eol}`);
  }
  if (isSeq(node)) {
    const last = node.items[node.items.length - 1] as Node | undefined;
    if (node.flow) {
      if (!last) {
        const at = node.range![0] + 1;
        return splice(at, at, added.join(", "));
      }
      const at = last.range![1];
      return splice(at, at, `, ${added.join(", ")}`);
    }
    const itemStart = last!.range![0];
    const lineStart = yaml.lastIndexOf("\n", itemStart) + 1;
    const indent = /^[ \t]*/.exec(yaml.slice(lineStart))![0];
    const at = yaml.indexOf("\n", itemStart) + 1;
    return splice(at, at, added.map((v) => `${indent}- ${v}${eol}`).join(""));
  }
  if (node == null || (isScalar(node) && node.value === null)) {
    const colon = yaml.indexOf(":", (pair.key as Node).range![1]);
    const written = node?.range && node.range[1] > node.range[0] ? node.range[1] : colon + 1;
    return splice(colon + 1, written, ` ${flow}`);
  }
  throw new Error(`${key} is not a list`);
}
