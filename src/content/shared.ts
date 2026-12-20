// Plumbing shared by the content parsers. Every error is one line,
// "<path relative to the content root>: <field>: <message>".
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import { parse as parseYaml } from "yaml";
import { z } from "zod";

export const DEFAULT_CONTENT_ROOT = "content/";

/** Anything that can answer "does this photo handle exist?" (Set or Map). */
export type HandleLookup = { has(handle: string): boolean };

export const handleSchema = z
  .string()
  .regex(/^[a-z0-9-]+$/, "must be lowercase a-z, 0-9 and -");

function isCalendarDate(value: string): boolean {
  const time = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value);
}

export const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "must be YYYY-MM-DD")
  .refine(isCalendarDate, "is not a real date");

/**
 * Paths (relative to root, "/" separated, sorted) of the .md files in root/dir.
 * A missing directory is an empty list.
 */
export function listMarkdown(
  root: string,
  dir: string,
  { recursive = false } = {},
): string[] {
  const full = path.join(root, dir);
  if (!existsSync(full)) return [];
  return readdirSync(full, { recursive, encoding: "utf8" })
    .filter((name) => name.endsWith(".md"))
    .map((name) => path.posix.join(dir, name.split(path.sep).join("/")))
    .sort();
}

export type MarkdownFile = {
  data: Record<string, unknown>;
  body: string;
  /** 1-based line number in the file of the first body line. */
  bodyStartLine: number;
};

/** Reads one file; on unreadable frontmatter records an error and returns null. */
export function readMarkdown(
  root: string,
  file: string,
  errors: string[],
): MarkdownFile | null {
  const raw = readFileSync(path.join(root, file), "utf8");
  try {
    // YAML 1.2 (the `yaml` package) keeps bare dates as strings, so a typo like
    // 2025-02-30 is rejected instead of rolling over to March. Passing options
    // also turns off gray-matter's cache, which hides errors on a second read.
    const parsed = matter(raw, {
      engines: { yaml: (source: string) => parseYaml(source) ?? {} },
    });
    const head = raw.slice(0, raw.length - parsed.content.length);
    return {
      data: parsed.data,
      body: parsed.content,
      bodyStartLine: head.split("\n").length,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message.split("\n")[0] : err;
    errors.push(`${file}: frontmatter: ${message}`);
    return null;
  }
}

/** Zod parse that records one error per issue and returns null on failure. */
export function validate<T>(
  schema: z.ZodType<T>,
  data: unknown,
  file: string,
  errors: string[],
): T | null {
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  for (const issue of result.error.issues) {
    const field = issue.path.join(".") || "frontmatter";
    errors.push(`${file}: ${field}: ${issue.message}`);
  }
  return null;
}

export function throwIfErrors(what: string, errors: string[]): void {
  if (errors.length === 0) return;
  throw new Error(`Invalid ${what}:\n${errors.join("\n")}`);
}
