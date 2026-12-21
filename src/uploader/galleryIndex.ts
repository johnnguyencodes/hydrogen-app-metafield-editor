import type { GalleryInput, GalleryPhoto, Usage } from "./galleryTypes";

export function buildGalleryIndex(input: GalleryInput): GalleryPhoto[] {
  return input.photos
    .map((photo): GalleryPhoto => {
      const handle = photo.handle;
      const gear: string[] = [];
      const plants: string[] = [];
      const usage: Usage[] = [];
      const seenGear = new Set<string>();
      const seenPlants = new Set<string>();
      const seenUsage = new Set<string>();

      const pushGear = (value: string | undefined) => {
        if (value === undefined || seenGear.has(value)) return;
        seenGear.add(value);
        gear.push(value);
      };

      const pushPlant = (value: string) => {
        if (seenPlants.has(value)) return;
        seenPlants.add(value);
        plants.push(value);
      };

      const pushUsage = (type: Usage["type"], ref: string) => {
        const key = `${type}\u0000${ref}`;
        if (seenUsage.has(key)) return;
        seenUsage.add(key);
        usage.push({ type, ref });
      };

      for (const value of [photo.camera, photo.lens, photo.film, photo.format]) {
        pushGear(value);
      }
      for (const item of input.gear) {
        if (item.main_photo === handle) {
          pushGear(item.handle);
          pushUsage("gear", item.handle);
        }
      }

      if (photo.plant !== undefined) pushPlant(photo.plant);
      for (const plant of input.plants) {
        const inJournal = plant.journal.some((entry) => entry.photos.includes(handle));
        const inCarousel = plant.carousel.includes(handle);
        if (inJournal) {
          pushPlant(plant.handle);
          pushUsage("plant-journal", plant.handle);
        }
        if (inCarousel) {
          pushPlant(plant.handle);
          pushUsage("plant-carousel", plant.handle);
        }
      }

      for (const post of input.posts) {
        if (post.photos.includes(handle)) {
          pushUsage(post.section === "plants" ? "blog" : "photo-journal", post.handle);
        }
      }

      return {
        handle,
        file: input.files[handle] ?? "",
        date: photo.date,
        alt: photo.alt,
        source: photo.source,
        kind: photo.kind,
        fields: Object.fromEntries(
          (["camera", "lens", "film", "format", "plant"] as const)
            .filter((key) => photo[key] !== undefined)
            .map((key) => [key, photo[key]]),
        ),
        ...(photo.aperture !== undefined ? { aperture: photo.aperture } : {}),
        ...(photo.shutter !== undefined ? { shutter: photo.shutter } : {}),
        gear,
        plants,
        usage,
      };
    })
    .sort((a, b) => (a.handle < b.handle ? -1 : a.handle > b.handle ? 1 : 0));
}