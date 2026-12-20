import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { stringify } from "yaml";
import type { Photo } from "../../src/content/photos";

export function renderPhotoFile(photo: Photo): { file: string; text: string } {
  const obj: Record<string, unknown> = {
    handle: photo.handle,
    kind: photo.kind,
    date: photo.date,
    source: photo.source,
    alt: photo.alt,
  };
  const optional: Record<string, string | undefined> = {
    camera: photo.camera,
    lens: photo.lens,
    film: photo.film,
    format: photo.format,
    plant: photo.plant,
    iso: photo.iso,
    aperture: photo.aperture,
    shutter: photo.shutter,
  };
  for (const [key, value] of Object.entries(optional)) {
    if (value !== undefined) obj[key] = value;
  }
  const text = `---\n${stringify(obj, { lineWidth: 0 })}---\n`;
  const file = `photos/${photo.date.slice(0, 4)}/${photo.handle}.md`;
  return { file, text };
}

export function writePhotoFiles(
  root: string,
  photos: Photo[],
): { written: number; unchanged: number } {
  let written = 0;
  let unchanged = 0;
  for (const photo of photos) {
    const { file, text } = renderPhotoFile(photo);
    const full = path.join(root, file);
    mkdirSync(path.dirname(full), { recursive: true });
    if (existsSync(full) && readFileSync(full, "utf8") === text) {
      unchanged += 1;
    } else {
      writeFileSync(full, text);
      written += 1;
    }
  }
  return { written, unchanged };
}