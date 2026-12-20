import { dateSchema } from "./shared";

const HANDLE = /^photo-(\d{4}-\d{2}-\d{2})-(\d{3})$/;

export function nextPhotoHandle(
  date: string,
  existingHandles: Iterable<string>,
): string {
  if (!dateSchema.safeParse(date).success) {
    throw new Error(`Invalid date: ${date}`);
  }
  const used = new Set<string>();
  for (const handle of existingHandles) {
    const match = HANDLE.exec(handle);
    if (match && match[1] === date) used.add(match[2]);
  }
  for (let index = 1; index <= 999; index++) {
    const padded = String(index).padStart(3, "0");
    if (!used.has(padded)) return `photo-${date}-${padded}`;
  }
  throw new Error(`All 999 handles are used for ${date}`);
}
