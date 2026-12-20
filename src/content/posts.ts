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
  | { type: "masonry"; items: { photo: string; preset: MasonryPreset }[] };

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
): Block[] {
  const lines = body.split(/\r?\n/);
  const blocks: Block[] = [];
  let text: string[] = [];
  let masonry: { photo: string; preset: MasonryPreset }[] | null = null;
  let masonryLine = 0;

  const err = (lineNo: number, message: string) =>
    errors.push(`${file}: line ${lineNo}: ${message}`);

  const checkHandle = (handle: string, lineNo: number) => {
    if (!HANDLE_RE.test(handle)) err(lineNo, `invalid handle "${handle}"`);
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
      } else {
        err(lineNo, `unknown directive "::${name}"`);
      }
      continue;
    }

    text.push(lines[i]);
  }

  flushText();
  if (masonry) err(masonryLine, "unclosed masonry group");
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
    const blocks = parseBlocks(fm.body, file, fm.bodyStartLine, errors);

    const blockHandles = blocks.flatMap((block) => {
      if (block.type === "photo") return [block.photo];
      if (block.type === "two_up") return block.photos;
      if (block.type === "masonry") return block.items.map((item) => item.photo);
      return [];
    });
    const hero = typeof fm.data.hero === "string" ? fm.data.hero : undefined;
    if (hero !== undefined && !photos.has(hero)) {
      errors.push(`${file}: hero: unknown photo handle "${hero}"`);
    }
    for (const handle of new Set(blockHandles)) {
      if (handle !== hero && !photos.has(handle)) {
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
