// Loads every content file, collecting all validation errors, and describes each
// local entity with what push needs: its identity and its mapper.
import { loadGear } from "../content/gear";
import { loadPhotos, photoMap } from "../content/photos";
import { loadPlants } from "../content/plants";
import { loadPosts } from "../content/posts";
import * as gearMapper from "../mappers/gear";
import * as journalMapper from "../mappers/journalEntry";
import * as photoMapper from "../mappers/photo";
import * as plantMapper from "../mappers/plant";
import * as postMapper from "../mappers/post";
import type { Canonical, GidLookup } from "../mappers/shared";

export type LocalEntity = {
  type: string;
  handle: string;
  canonical: (lookup: GidLookup) => Canonical;
  /** Photos only: what to upload when the photo has no file in Shopify. */
  image?: { source: string; alt: string };
};

export type LocalContent = {
  entities: LocalEntity[];
  /** Every product handle that a content file is, or points at. */
  productHandles: string[];
};

export function loadContent(root?: string): LocalContent {
  const errors: string[] = [];
  const attempt = <T>(load: () => T[]): T[] => {
    try {
      return load();
    } catch (err) {
      errors.push((err as Error).message);
      return [];
    }
  };

  const photos = attempt(() => loadPhotos(root));
  // If the photos themselves are invalid, don't also report every reference to
  // them as unknown.
  const known = errors.length > 0 ? { has: () => true } : photoMap(photos);
  const gear = attempt(() => loadGear(known, root));
  const plants = attempt(() => loadPlants(known, root));
  const posts = attempt(() => loadPosts(known, root));
  if (errors.length > 0) throw new Error(errors.join("\n"));

  const journal = plants.flatMap((plant) => plant.journal);
  const entities: LocalEntity[] = [
    ...photos.map((p) => ({
      type: "photo",
      handle: p.handle,
      canonical: (l: GidLookup) => photoMapper.toCanonical(p, l),
      image: { source: p.source, alt: p.alt },
    })),
    ...gear.map((g) => ({
      type: g.type,
      handle: g.handle,
      canonical: (l: GidLookup) => gearMapper.toCanonical(g, l),
    })),
    ...journal.map((e) => ({
      type: "plant_journal_entry",
      handle: e.handle,
      canonical: (l: GidLookup) => journalMapper.toCanonical(e, l),
    })),
    ...plants.map((p) => ({
      type: "product",
      handle: p.handle,
      canonical: (l: GidLookup) => plantMapper.toCanonical(p, l),
    })),
    ...posts.map((p) => ({
      type: "post",
      handle: p.handle,
      canonical: (l: GidLookup) => postMapper.toCanonical(p, l),
    })),
  ];

  const productHandles = [
    ...plants.map((p) => p.handle),
    ...photos.flatMap((p) => (p.plant ? [p.plant] : [])),
  ];
  return { entities, productHandles };
}
