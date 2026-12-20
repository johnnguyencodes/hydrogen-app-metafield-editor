import type { Photo } from "../content/photos";
import {
  compactFields,
  metaobjectCanonical,
  metaobjectFragment,
  metaobjectInput,
  requireGearGid,
  requireGid,
} from "./shared";
import type {
  Canonical,
  GidLookup,
  MetaobjectInput,
  MetaobjectNode,
} from "./shared";

export const MANAGED = [
  "image",
  "kind",
  "plant",
  "sort_key",
  "date",
  "index",
  "alt",
  "camera_body",
  "lens",
  "film_stock",
  "film_format",
  "iso",
  "aperture",
  "shutterspeed",
] as const;

export function toCanonical(photo: Photo, lookup: GidLookup): Canonical {
  const fields = compactFields({
    image: lookup(`photo-file:${photo.handle}`),
    kind: photo.kind,
    date: photo.date,
    alt: photo.alt,
    sort_key: photo.handle.slice("photo-".length),
    index: photo.handle.slice(-3),
    plant:
      photo.kind === "plant" && photo.plant
        ? requireGid(lookup, "product", photo.plant, photo.handle, "plant")
        : undefined,
    camera_body: photo.camera
      ? requireGearGid(lookup, "camerabody", photo.camera, photo.handle, "camera")
      : undefined,
    lens: photo.lens
      ? requireGearGid(lookup, "lens", photo.lens, photo.handle, "lens")
      : undefined,
    film_stock: photo.film
      ? requireGearGid(lookup, "filmstock", photo.film, photo.handle, "film")
      : undefined,
    film_format: photo.format
      ? requireGearGid(lookup, "filmformat", photo.format, photo.handle, "format")
      : undefined,
    iso: photo.iso,
    aperture: photo.aperture,
    shutterspeed: photo.shutter,
  });
  return { type: "photo", handle: photo.handle, fields };
}

export function toInput(canonical: Canonical): MetaobjectInput {
  return metaobjectInput(canonical);
}

export const FRAGMENT = metaobjectFragment("PhotoMapperFields");

export function remoteToCanonical(node: MetaobjectNode): Canonical {
  return metaobjectCanonical(node, MANAGED);
}