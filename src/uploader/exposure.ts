// Shutter speed and aperture: the dropdown lists and a normalizer that turns
// typed text into the photo schema's format (see src/content/photos.ts).

export const APERTURE_VALUES: string[] = [
  "f/1.4", "f/1.8", "f/2", "f/2.5", "f/2.8", "f/3.5", "f/4", "f/4.5",
  "f/5", "f/5.6", "f/6.3", "f/8", "f/11", "f/16", "f/22", "f/32",
];

export const SHUTTER_VALUES: string[] = [
  "1/8000", "1/4000", "1/2000", "1/1000", "1/500", "1/250", "1/125", "1/60",
  "1/30", "1/15", "1/8", "1/4", "1/2", "1s", "2s", "4s", "8s",
];

export type Normalized = { ok: true; value: string | undefined } | { ok: false; error: string };

const positive = (n: string) => Number(n) > 0;

/** "2.8", "f2.8", "F/ 2.8" -> "f/2.8"; empty -> no value. */
export function normalizeAperture(input: string): Normalized {
  const text = input.trim();
  if (text === "") return { ok: true, value: undefined };
  const m = /^(?:f\s*\/?\s*)?(\d+(?:\.\d+)?)$/i.exec(text);
  if (!m || !positive(m[1])) return { ok: false, error: "aperture must look like f/2.8" };
  return { ok: true, value: `f/${m[1]}` };
}

/** "125", "1/125", "1/125s" -> "1/125"; "2s", "2 s" -> "2s"; empty -> no value. */
export function normalizeShutter(input: string): Normalized {
  const text = input.trim();
  if (text === "") return { ok: true, value: undefined };
  const seconds = /^(\d+)\s*s$/i.exec(text);
  if (seconds && positive(seconds[1])) return { ok: true, value: `${seconds[1]}s` };
  const fraction = /^(?:1\s*\/\s*)?(\d+)\s*s?$/i.exec(text);
  if (fraction && positive(fraction[1])) return { ok: true, value: `1/${fraction[1]}` };
  return { ok: false, error: "shutter must look like 1/125 or 2s" };
}
