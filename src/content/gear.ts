import { z } from "zod";
import { GEAR_TYPES } from "../../schema/definitions";
import { renderMarkdown } from "../lib/markdown";
import {
  DEFAULT_CONTENT_ROOT,
  handleSchema,
  dateSchema,
  listMarkdown,
  readMarkdown,
  validate,
  throwIfErrors,
  type HandleLookup,
} from "./shared";

export type Gear = {
  handle: string;
  type: (typeof GEAR_TYPES)[number];
  display_name: string;
  date: string;
  summary?: string;
  main_photo?: string;
  sort_order?: number;
  /** Lens mount (editor-only: used to group uploader dropdowns, never pushed). */
  mount?: string;
  body: string;
  bodyHtml: string;
};

const gearFrontmatter = z.strictObject({
  handle: handleSchema,
  type: z.enum(GEAR_TYPES),
  display_name: z.string().min(1, "must be non-empty"),
  date: dateSchema,
  summary: z.string().optional(),
  main_photo: handleSchema.optional(),
  sort_order: z.number().int().optional(),
  mount: z.string().trim().min(1, "must be non-empty").optional(),
});

export function loadGear(
  photos: HandleLookup,
  root: string = DEFAULT_CONTENT_ROOT,
): Gear[] {
  const errors: string[] = [];
  const gear: Gear[] = [];
  const seen = new Map<string, string>();

  for (const file of listMarkdown(root, "gear")) {
    const parsed = readMarkdown(root, file, errors);
    if (parsed === null) continue;

    const raw = parsed.data;

    if (typeof raw.main_photo === "string" && !photos.has(raw.main_photo)) {
      errors.push(`${file}: main_photo: unknown photo handle ${raw.main_photo}`);
    }

    if (typeof raw.handle === "string") {
      const other = seen.get(raw.handle);
      if (other !== undefined) {
        errors.push(
          `${file}: handle: duplicate handle ${raw.handle} (also in ${other})`,
        );
      } else {
        seen.set(raw.handle, file);
      }
    }

    const data = validate(gearFrontmatter, raw, file, errors);
    if (data === null) continue;

    gear.push({
      ...data,
      body: parsed.body,
      bodyHtml: renderMarkdown(parsed.body),
    });
  }

  throwIfErrors("gear", errors);
  return gear.sort((a, b) => a.handle.localeCompare(b.handle));
}