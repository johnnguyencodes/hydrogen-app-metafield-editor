import type { Photo } from "../../src/content/photos";
import { nextPhotoHandle } from "../../src/content/photoHandle";
import { formatAperture, formatShutter } from "./format";

export type SourcePhotography = {
  alt: string;
  image: { url: string };
  meta: Record<string, string | number | undefined>;
};

export type SourcePlant = {
  handle: string;
  metafields: { namespace: string; key: string; value: unknown }[];
};

export type MapEntry = {
  handle: string;
  plant: string;
  role: "carousel" | "journal";
  index: number;
  url: string;
};

export type BuildResult = {
  photos: Photo[];
  map: MapEntry[];
  problems: string[];
  skipped: string[];
};

type PlantImageEntry = {
  alt?: string;
  image?: { url?: string };
  meta?: { category?: string; date?: string };
};

type GearField = { photoKey: "camera" | "lens" | "film" | "format"; sourceField: string };

const GEAR_FIELDS: GearField[] = [
  { photoKey: "camera", sourceField: "cameraBody" },
  { photoKey: "lens", sourceField: "lens" },
  { photoKey: "film", sourceField: "filmStockBrand" },
  { photoKey: "format", sourceField: "filmFormat" },
];

function isMissing(value: string | number | undefined): boolean {
  return value === undefined || value === "" || value === "unknown";
}

function str(value: string | number | undefined): string {
  return value === undefined ? "" : String(value);
}

export function buildPhotos(
  photography: SourcePhotography[],
  plants: SourcePlant[],
): BuildResult {
  const photos: Photo[] = [];
  const map: MapEntry[] = [];
  const problems: string[] = [];
  const skipped: string[] = [];
  const usedHandles = new Set<string>();

  const sortedPhotography = [...photography].sort((a, b) => {
    const aDate = str(a.meta.date);
    const bDate = str(b.meta.date);
    if (aDate !== bDate) return aDate < bDate ? -1 : 1;
    const aIndex = str(a.meta.index);
    const bIndex = str(b.meta.index);
    return aIndex < bIndex ? -1 : aIndex > bIndex ? 1 : 0;
  });

  for (const entry of sortedPhotography) {
    const meta = entry.meta;
    const date = str(meta.date);
    const handle = `photo-${date}-${str(meta.index)}`;
    if (usedHandles.has(handle)) {
      problems.push(`${handle}: duplicate handle`);
      continue;
    }
    usedHandles.add(handle);

    const photo: Photo = {
      handle,
      kind: "photography",
      date,
      source: entry.image.url,
      alt: entry.alt,
    };

    for (const { photoKey, sourceField } of GEAR_FIELDS) {
      const value = meta[sourceField];
      if (isMissing(value)) {
        problems.push(`${handle}: missing ${sourceField}`);
      } else {
        photo[photoKey] = String(value);
      }
    }

    // Digital photos carry "iso-64" in the source, film photos a bare "400".
    const rawIso = typeof meta.isoNumber === "string" ? meta.isoNumber.replace(/^iso-/, "") : undefined;
    const iso = rawIso;
    if (iso !== undefined && /^\d+$/.test(iso) && Number(iso) > 0) {
      photo.iso = iso;
      // Digital ("45mp") has no ISO-suffixed stock handle. Film stock handles in Shopify carry the ISO ("fujifilm-400"), while the
      // source only has the brand ("fujifilm") plus a separate ISO.
      if (photo.film !== undefined && photo.film !== "45mp" && !photo.film.endsWith(`-${iso}`)) {
        photo.film = `${photo.film}-${iso}`;
      }
    }

    if (typeof meta.aperture === "string") {
      const aperture = formatAperture(meta.aperture);
      if (aperture !== undefined) photo.aperture = aperture;
    }
    if (typeof meta.shutterspeed === "string") {
      const shutter = formatShutter(meta.shutterspeed);
      if (shutter !== undefined) photo.shutter = shutter;
    }

    photos.push(photo);
  }

  const sortedPlants = [...plants].sort((a, b) =>
    a.handle < b.handle ? -1 : a.handle > b.handle ? 1 : 0,
  );

  for (const plant of sortedPlants) {
    const metafield = plant.metafields.find(
      (field) => field.namespace === "plant" && field.key === "images",
    );
    if (!metafield || !Array.isArray(metafield.value)) continue;
    const entries = metafield.value as PlantImageEntry[];

    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      const url = entry?.image?.url;
      if (typeof url !== "string") {
        skipped.push(`${plant.handle}#${i}: not an image`);
        continue;
      }

      const category = entry.meta?.category;
      if (category !== "carousel" && category !== "journal") {
        skipped.push(`${plant.handle}#${i}: category ${category}`);
        continue;
      }

      const date = entry.meta?.date;
      if (typeof date !== "string") {
        skipped.push(`${plant.handle}#${i}: missing date`);
        continue;
      }

      const handle = nextPhotoHandle(date, usedHandles);
      usedHandles.add(handle);

      photos.push({
        handle,
        kind: "plant",
        date,
        source: url,
        alt: entry.alt ?? "",
        plant: plant.handle,
      });
      map.push({ handle, plant: plant.handle, role: category, index: i, url });
    }
  }

  return { photos, map, problems, skipped };
}