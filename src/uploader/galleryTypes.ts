// Shared shapes for the gallery tab (index builder, filter, server route).

export const USAGE_TYPES = [
  "gear",
  "blog",
  "photo-journal",
  "plant-journal",
  "plant-carousel",
] as const;
export type UsageType = (typeof USAGE_TYPES)[number];

/** One place a photo is used. `ref` is the handle of the gear / post / plant. */
export type Usage = { type: UsageType; ref: string };

export type GalleryPhoto = {
  handle: string;
  /** Path of the photo's .md file relative to the repo root, e.g. content/photos/2025/photo-2025-01-01-001.md */
  file: string;
  date: string;
  alt: string;
  source: string;
  /** The URL the page shows: set by the server from source and .sync/state.json (see galleryImage.ts). */
  image?: string;
  kind: "photography" | "plant";
  /** The photo's own frontmatter links (which slot each handle fills), for editing. */
  fields: { camera?: string; lens?: string; film?: string; format?: string; plant?: string };
  /** Hand-typed camera settings, in the schema's format (f/2.8, 1/125, 2s). */
  aperture?: string;
  shutter?: string;
  /** Plant handles: the photo's own plant plus plants whose journal or carousel use it. */
  plants: string[];
  /** Gear handles: the photo's camera/lens/film/format plus gear whose main_photo it is. */
  gear: string[];
  usage: Usage[];
};

/** Minimal inputs, so the builder is a pure function that is easy to test. */
export type GalleryInput = {
  photos: {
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
    aperture?: string;
    shutter?: string;
  }[];
  /** handle -> .md path relative to the repo root */
  files: Record<string, string>;
  gear: { handle: string; main_photo?: string }[];
  plants: {
    handle: string;
    carousel: string[];
    journal: { photos: string[] }[];
  }[];
  posts: { handle: string; section: "photography" | "plants"; photos: string[] }[];
};

export type GalleryFilter = {
  /** Keep photos that have ANY of these usage types; "unused" keeps photos with no usage. */
  usage?: (UsageType | "unused")[];
  plant?: string;
  gear?: string;
  /** Inclusive YYYY-MM-DD bounds. */
  from?: string;
  to?: string;
  /** Case-insensitive substring of the handle. */
  q?: string;
};

/** Fields the gallery may edit. Date is deliberately absent: it is part of the handle. */
export const EDIT_FIELDS = [
  "alt",
  "camera",
  "lens",
  "film",
  "format",
  "plant",
  "aperture",
  "shutter",
] as const;
export type EditField = (typeof EDIT_FIELDS)[number];
/** In a patch, "" for aperture or shutter removes the key from the file. */
export type PhotoPatch = Partial<Record<EditField, string>>;
export type PhotoChange = { handle: string; patch: PhotoPatch };

/** Handles that exist in content/, for validating an edit. */
export type KnownHandles = {
  camera: string[];
  lens: string[];
  film: string[];
  format: string[];
  plant: string[];
};
