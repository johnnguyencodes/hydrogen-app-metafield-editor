import { z } from "zod";
import {
  DEFAULT_CONTENT_ROOT,
  dateSchema,
  handleSchema,
  listMarkdown,
  readMarkdown,
  throwIfErrors,
  validate,
} from "./shared";

export type Photo = {
  handle: string;
  kind: "photography" | "plant";
  date: string;
  source: string;
  alt: string;
  camera?: string;
  lens?: string;
  film?: string;
  format?: string;
  plant?: string;
  iso?: string;
  aperture?: string;
  shutter?: string;
};

const handlePattern = /^photo-\d{4}-\d{2}-\d{2}-\d{3}$/;

const isoSchema = z
  .union([z.number(), z.string()])
  .refine(
    (value) =>
      typeof value === "number"
        ? Number.isInteger(value) && value > 0
        : /^\d+$/.test(value) && Number(value) > 0,
    "must be a positive integer",
  )
  .transform((value) => String(value));

const photoSchema = z.strictObject({
  handle: z.string().regex(handlePattern, "must match photo-YYYY-MM-DD-NNN"),
  kind: z.enum(["photography", "plant"]),
  date: dateSchema,
  source: z.string().min(1, "must not be empty"),
  alt: z.string(),
  camera: handleSchema.optional(),
  lens: handleSchema.optional(),
  film: handleSchema.optional(),
  format: handleSchema.optional(),
  plant: handleSchema.optional(),
  iso: isoSchema.optional(),
  aperture: z
    .string()
    .regex(/^f\/\d+(\.\d+)?$/, "must be f/<number>")
    .optional(),
  shutter: z
    .string()
    .regex(/^(1\/\d+|\d+s)$/, "must be 1/<number> or <number>s")
    .optional(),
});

function checkRaw(
  file: string,
  data: Record<string, unknown>,
  errors: string[],
): void {
  if (data.kind === "plant" || data.kind === "photography") {
    const required =
      data.kind === "plant"
        ? ["plant"]
        : ["camera", "lens", "film", "format"];
    const forbidden =
      data.kind === "plant"
        ? ["camera", "lens", "film", "format"]
        : ["plant"];
    for (const field of required) {
      if (data[field] === undefined) {
        errors.push(`${file}: ${field}: required when kind is "${data.kind}"`);
      }
    }
    for (const field of forbidden) {
      if (data[field] !== undefined) {
        errors.push(`${file}: ${field}: must be absent when kind is "${data.kind}"`);
      }
    }
  }
  if (typeof data.handle === "string" && typeof data.date === "string") {
    const match = /^photo-(\d{4}-\d{2}-\d{2})-\d{3}$/.exec(data.handle);
    if (match && match[1] !== data.date) {
      errors.push(
        `${file}: handle: date "${data.date}" does not match the date in the handle (${match[1]})`,
      );
    }
  }
}

export function loadPhotos(root: string = DEFAULT_CONTENT_ROOT): Photo[] {
  const errors: string[] = [];
  const photos: Photo[] = [];
  const firstSeen = new Map<string, string>();
  for (const file of listMarkdown(root, "photos", { recursive: true })) {
    const md = readMarkdown(root, file, errors);
    if (!md) continue;
    checkRaw(file, md.data, errors);
    const handle = md.data.handle;
    if (typeof handle === "string") {
      const earlier = firstSeen.get(handle);
      if (earlier === undefined) firstSeen.set(handle, file);
      else errors.push(`${file}: handle: duplicate handle, also in ${earlier}`);
    }
    const photo = validate(photoSchema, md.data, file, errors);
    if (photo) photos.push(photo);
  }
  photos.sort((a, b) => (a.handle < b.handle ? -1 : a.handle > b.handle ? 1 : 0));
  throwIfErrors("photos", errors);
  return photos;
}

export function photoMap(photos: Photo[]): Map<string, Photo> {
  return new Map(photos.map((photo) => [photo.handle, photo]));
}