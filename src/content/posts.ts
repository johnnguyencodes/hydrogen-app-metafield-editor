import { z } from "zod";
import { isMasonryPreset, type MasonryPreset } from "../../schema/definitions";
import { renderMarkdown } from "../lib/markdown";
import {
  DEFAULT_CONTENT_ROOT,
  type HandleLookup,
  handleSchema,
  dateSchema,
  listMarkdown,
  readMarkdown,
  validate,
  throwIfErrors,
} from "./shared";

const frontmatterSchema = z.strictObject({
  title: z.string().min(1, "must not be empty"),
  slug: handleSchema,
  section: z.enum(["photography", "plants"]),
  date: dateSchema,
  excerpt: z.string(),
  hero: handleSchema,
  tags: z.array(z.string()).default([]),
  redirect_from: z
    .array(z.string().refine((s) => s.startsWith("/"), 'must start with "/"'))
    .default([]),
  seo_description: z.string().optional(),
  draft: z.boolean().default(false),
});

export type Block =
  | { type: "text"; html: string }
  | { type: "photo"; photo: string }
  | { type: "two_up"; photos: [string, string] }
  | { type: "masonry"; items: { photo: string; preset: MasonryPreset }[] }
  | { type: "rows"; rows: { photos: string[]; mobile?: number[] }[] };

export type Post = {
  handle: string;
  title: string;
  slug: string;
  section: "photography" | "plants";
  date: string;
  excerpt: string;
  hero: string;
  tags: string[];
  redirect_from: string[];
  seo_description?: string;
  /** Hidden until false. The push/mapper must honor this (e.g. metaobject status DRAFT). */
  draft: boolean;
  body: string;
  blocks: Block[];
  photos: string[];
};

const HANDLE_RE = /^[a-z0-9-]+$/;

export function parseBlocks(
  body: string,
  file: string,
  bodyStartLine: number,
  errors: string[],
  known?: HandleLookup,
): Block[] {
  const lines = body.split(/\r?\n/);
  const blocks: Block[] = [];
  let text: string[] = [];
  let masonry: { photo: string; preset: MasonryPreset }[] | null = null;
  let masonryLine = 0;
  // ::rows state: finished groups plus the group being read.
  let rows: { photos: string[]; mobile?: number[] }[] | null = null;
  let rowsLine = 0;
  let rowsHadGroup = false;
  let group: { photos: string[]; mobile?: number[]; mobileLine?: number } | null = null;

  const err = (lineNo: number, message: string) =>
    errors.push(`${file}: line ${lineNo}: ${message}`);

  const checkHandle = (handle: string, lineNo: number) => {
    if (!HANDLE_RE.test(handle)) err(lineNo, `invalid handle "${handle}"`);
  };

  const endGroup = () => {
    if (!rows || !group) return;
    const g = group;
    group = null;
    rowsHadGroup = true;
    if (g.photos.length === 0) {
      err(g.mobileLine ?? rowsLine, "empty group");
      return;
    }
    if (g.mobile) {
      const sum = g.mobile.reduce((a, b) => a + b, 0);
      if (sum !== g.photos.length) {
        err(
          g.mobileLine ?? rowsLine,
          `mobile sum ${sum} does not match ${g.photos.length} photos`,
        );
      }
    }
    rows.push(
      g.mobile ? { photos: g.photos, mobile: g.mobile } : { photos: g.photos },
    );
  };

  const flushText = () => {
    const joined = text.join("\n");
    text = [];
    if (joined.trim() !== "") {
      blocks.push({ type: "text", html: renderMarkdown(joined) });
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const lineNo = bodyStartLine + i;
    const trimmed = lines[i].trimEnd();

    if (masonry && !trimmed.startsWith("::")) {
      if (trimmed === "") continue; // blank lines are fine inside a group
      const words = trimmed.trim().split(/\s+/);
      if (words.length !== 2) {
        err(lineNo, `expected "<handle> <preset>", got ${words.length} words`);
        continue;
      }
      const [handle, preset] = words;
      checkHandle(handle, lineNo);
      if (!isMasonryPreset(preset)) {
        err(lineNo, `unknown masonry preset "${preset}"`);
        continue;
      }
      masonry.push({ photo: handle, preset });
      continue;
    }

    if (rows && !trimmed.startsWith("::")) {
      if (trimmed.trim() === "") {
        endGroup(); // a blank line ends the current group
        continue;
      }
      const line = trimmed.trim();
      if (/^mobile:/i.test(line)) {
        if (group) {
          err(lineNo, "mobile: must be the first line of a group");
          continue;
        }
        group = { photos: [], mobileLine: lineNo };
        const spec = line.slice("mobile:".length).trim();
        if (!/^\d+(\s*\+\s*\d+)*$/.test(spec)) {
          err(lineNo, `invalid mobile layout "${spec}" (expected e.g. 1+2)`);
          continue;
        }
        const nums = spec.split("+").map((n) => Number(n.trim()));
        const bad = nums.find((n) => n < 1 || n > 3);
        if (bad !== undefined) {
          err(lineNo, `mobile number ${bad} out of range 1-3`);
          continue;
        }
        group.mobile = nums;
        continue;
      }
      if (/\s/.test(line)) {
        err(lineNo, `expected one photo handle per line, got "${line}"`);
        continue;
      }
      checkHandle(line, lineNo);
      if (known && !known.has(line)) err(lineNo, `unknown photo handle "${line}"`);
      group ??= { photos: [] };
      group.photos.push(line);
      continue;
    }

    if (trimmed.startsWith("::")) {
      flushText();
      const rest = trimmed.slice(2).trim();
      const args = rest === "" ? [] : rest.split(/\s+/);

      if (masonry) {
        const items = masonry;
        masonry = null;
        if (args.length === 0) {
          if (items.length === 0) err(masonryLine, "empty masonry group");
          blocks.push({ type: "masonry", items });
          continue;
        }
        // Another directive ends the group; report it, then handle that line.
        err(masonryLine, "unclosed masonry group");
      }
      if (rows) {
        endGroup();
        const done = rows;
        rows = null;
        if (args.length === 0) {
          if (!rowsHadGroup) err(rowsLine, "empty rows group");
          blocks.push({ type: "rows", rows: done });
          continue;
        }
        err(rowsLine, "unclosed rows group");
      }
      if (args.length === 0) {
        err(lineNo, 'stray "::" with no open masonry group');
        continue;
      }

      const [name, ...handles] = args;
      if (name === "photo") {
        if (handles.length !== 1) {
          err(lineNo, "::photo takes exactly 1 argument");
          continue;
        }
        checkHandle(handles[0], lineNo);
        blocks.push({ type: "photo", photo: handles[0] });
      } else if (name === "two-up") {
        if (handles.length !== 2) {
          err(lineNo, "::two-up takes exactly 2 arguments");
          continue;
        }
        checkHandle(handles[0], lineNo);
        checkHandle(handles[1], lineNo);
        blocks.push({ type: "two_up", photos: [handles[0], handles[1]] });
      } else if (name === "masonry") {
        if (handles.length !== 0) {
          err(lineNo, "::masonry takes no arguments");
          continue;
        }
        masonry = [];
        masonryLine = lineNo;
      } else if (name === "rows") {
        if (handles.length !== 0) {
          err(lineNo, "::rows takes no arguments");
          continue;
        }
        rows = [];
        rowsLine = lineNo;
        rowsHadGroup = false;
        group = null;
      } else {
        err(lineNo, `unknown directive "::${name}"`);
      }
      continue;
    }

    text.push(lines[i]);
  }

  flushText();
  if (masonry) err(masonryLine, "unclosed masonry group");
  if (rows) err(rowsLine, "unclosed rows group");
  return blocks;
}

export function loadPosts(
  photos: HandleLookup,
  root: string = DEFAULT_CONTENT_ROOT,
): Post[] {
  const errors: string[] = [];
  const posts: Post[] = [];

  for (const file of listMarkdown(root, "posts")) {
    const fm = readMarkdown(root, file, errors);
    if (!fm) continue;

    const expectedSlug = file.replace(/^posts\//, "").replace(/\.md$/, "");
    if (fm.data.slug !== expectedSlug) {
      errors.push(`${file}: slug: must equal the file name "${expectedSlug}"`);
    }

    const meta = validate(frontmatterSchema, fm.data, file, errors);
    const blocks = parseBlocks(fm.body, file, fm.bodyStartLine, errors, photos);

    const blockHandles = blocks.flatMap((block) => {
      if (block.type === "photo") return [block.photo];
      if (block.type === "two_up") return block.photos;
      if (block.type === "masonry") return block.items.map((item) => item.photo);
      if (block.type === "rows") return block.rows.flatMap((row) => row.photos);
      return [];
    });
    // Rows handles are checked (with line numbers) inside parseBlocks.
    const rowsHandles = new Set(
      blocks.flatMap((b) => (b.type === "rows" ? b.rows.flatMap((r) => r.photos) : [])),
    );
    const hero = typeof fm.data.hero === "string" ? fm.data.hero : undefined;
    if (hero !== undefined && !photos.has(hero)) {
      errors.push(`${file}: hero: unknown photo handle "${hero}"`);
    }
    for (const handle of new Set(blockHandles)) {
      if (handle !== hero && !rowsHandles.has(handle) && !photos.has(handle)) {
        errors.push(`${file}: body: unknown photo handle "${handle}"`);
      }
    }
    if (!meta) continue;

    posts.push({
      handle: meta.slug,
      title: meta.title,
      slug: meta.slug,
      section: meta.section,
      date: meta.date,
      excerpt: meta.excerpt,
      hero: meta.hero,
      tags: meta.tags,
      redirect_from: meta.redirect_from,
      seo_description: meta.seo_description,
      draft: meta.draft,
      body: fm.body,
      blocks,
      photos: [...new Set([meta.hero, ...blockHandles])],
    });
  }

  posts.sort((a, b) => (a.handle < b.handle ? -1 : a.handle > b.handle ? 1 : 0));
  throwIfErrors("posts", errors);
  return posts;
}
