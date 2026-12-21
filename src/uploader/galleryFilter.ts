import type { GalleryFilter, GalleryPhoto } from "./galleryTypes";

/** Keep photos matching every given criterion; absent/empty criteria are ignored. */
export function filterGallery(photos: GalleryPhoto[], filter: GalleryFilter): GalleryPhoto[] {
  const usage = filter.usage && filter.usage.length > 0 ? filter.usage : undefined;
  const plant = filter.plant || undefined;
  const gear = filter.gear || undefined;
  const from = filter.from || undefined;
  const to = filter.to || undefined;
  const q = filter.q?.trim() ? filter.q.trim().toLowerCase() : undefined;

  return photos.filter((photo) => {
    if (usage) {
      const matched = usage.some((u) =>
        u === "unused" ? photo.usage.length === 0 : photo.usage.some((entry) => entry.type === u),
      );
      if (!matched) return false;
    }
    if (plant && !photo.plants.includes(plant)) return false;
    if (gear && !photo.gear.includes(gear)) return false;
    if (from && photo.date < from) return false;
    if (to && photo.date > to) return false;
    if (q && !photo.handle.toLowerCase().includes(q)) return false;
    return true;
  });
}