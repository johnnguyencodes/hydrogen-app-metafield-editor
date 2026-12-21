import { normalizeAperture, normalizeShutter } from "./exposure";
import { EDIT_FIELDS, type KnownHandles, type PhotoChange } from "./galleryTypes";

export class EditError extends Error {
  constructor(public errors: string[]) {
    super(errors.join("\n"));
  }
}

const HANDLE = /^photo-\d{4}-\d{2}-\d{2}-\d{3}$/;
const MAX_CHANGES = 500;
const MAX_ALT = 1000;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Checks an edit request; collects every problem, throws EditError if any. */
export function validateEdit(input: unknown, known: KnownHandles): PhotoChange[] {
  if (!isObject(input) || !Array.isArray(input.changes) || input.changes.length === 0) {
    throw new EditError(["changes: expected a non-empty list"]);
  }
  if (input.changes.length > MAX_CHANGES) {
    throw new EditError([`changes: at most ${MAX_CHANGES} photos per request`]);
  }
  const errors: string[] = [];
  const seen = new Set<string>();
  const result: PhotoChange[] = [];
  input.changes.forEach((change: unknown, i) => {
    if (!isObject(change) || typeof change.handle !== "string" || !HANDLE.test(change.handle)) {
      errors.push(`changes[${i}]: handle: must match photo-YYYY-MM-DD-NNN`);
      return;
    }
    const handle = change.handle;
    const fail = (message: string) => errors.push(`${handle}: ${message}`);
    if (seen.has(handle)) fail("listed twice");
    seen.add(handle);
    const patch = change.patch;
    if (!isObject(patch) || Object.keys(patch).length === 0) {
      return fail("patch: expected at least one field");
    }
    let ok = true;
    const clean: Record<string, string> = {};
    for (const [field, value] of Object.entries(patch)) {
      if (!(EDIT_FIELDS as readonly string[]).includes(field)) {
        fail(`${field}: unknown field`);
        ok = false;
      } else if (typeof value !== "string") {
        fail(`${field}: must be a string`);
        ok = false;
      } else if (field === "aperture" || field === "shutter") {
        const r = (field === "aperture" ? normalizeAperture : normalizeShutter)(value);
        if (r.ok) clean[field] = r.value ?? "";
        else {
          fail(`${field}: ${r.error}`);
          ok = false;
        }
      } else if (field === "alt") {
        if (/[\r\n]/.test(value)) {
          fail("alt: must be one line");
          ok = false;
        } else if (value.length > MAX_ALT) {
          fail(`alt: at most ${MAX_ALT} characters`);
          ok = false;
        }
      } else if (!known[field as keyof KnownHandles].includes(value)) {
        fail(`${field}: unknown handle "${value}"`);
        ok = false;
      }
    }
    if (ok) result.push({ handle, patch: { ...(patch as PhotoChange["patch"]), ...clean } });
  });
  if (errors.length > 0) throw new EditError(errors);
  return result;
}
