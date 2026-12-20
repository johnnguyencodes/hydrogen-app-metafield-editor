import { GEAR_TYPES } from "../../schema/definitions";
import type { GearFile } from "./gearFiles";

export type GearType = (typeof GEAR_TYPES)[number];

export type SeoEntry = {
  type: GearType;
  handle: string;
  title: string;
  description: string;
  mediaUrl?: string;
  updatedAt: string;
};

export type ShopifyGear = {
  type: GearType;
  handle: string;
  displayName: string;
  updatedAt: string;
};

export type PhotoRef = {
  handle: string;
  date: string;
  source: string;
  camera?: string;
  lens?: string;
  film?: string;
  format?: string;
};

export type ReportRow = {
  type: GearType;
  handle: string;
  inPlan: boolean;
  inShopify: boolean;
  photoCount: number;
  dateSource: "shopify" | "photo" | "seo" | "none";
};

type GearRef = {
  type: GearType;
  handle: string;
  seo?: SeoEntry;
  shopify?: ShopifyGear;
  photos: PhotoRef[];
};

type PhotoGearField = {
  field: "camera" | "lens" | "film" | "format";
  type: GearType;
};

const PHOTO_GEAR_FIELDS: PhotoGearField[] = [
  { field: "camera", type: "camerabody" },
  { field: "lens", type: "lens" },
  { field: "film", type: "filmstock" },
  { field: "format", type: "filmformat" },
];

const DISPLAY_NAME_PREFIX = /^Ph\w*graphy - /;

function stripQuery(url: string): string {
  const queryStart = url.indexOf("?");
  return queryStart === -1 ? url : url.slice(0, queryStart);
}

export function buildGear(
  seo: SeoEntry[],
  shopify: ShopifyGear[],
  photos: PhotoRef[],
): { gear: GearFile[]; report: ReportRow[]; problems: string[] } {
  const problems: string[] = [];
  const refs = new Map<string, GearRef>();

  const refFor = (type: GearType, handle: string): GearRef => {
    const key = `${type}:${handle}`;
    let ref = refs.get(key);
    if (ref === undefined) {
      ref = { type, handle, photos: [] };
      refs.set(key, ref);
    }
    return ref;
  };

  for (const entry of seo) {
    refFor(entry.type, entry.handle).seo = entry;
  }
  for (const entry of shopify) {
    refFor(entry.type, entry.handle).shopify = entry;
  }
  for (const photo of photos) {
    for (const { field, type } of PHOTO_GEAR_FIELDS) {
      const handle = photo[field];
      if (handle !== undefined && handle !== "") {
        refFor(type, handle).photos.push(photo);
      }
    }
  }

  const sortedRefs = [...refs.values()].sort((a, b) => {
    const typeOrder = GEAR_TYPES.indexOf(a.type) - GEAR_TYPES.indexOf(b.type);
    if (typeOrder !== 0) return typeOrder;
    return a.handle < b.handle ? -1 : a.handle > b.handle ? 1 : 0;
  });

  const gear: GearFile[] = [];
  const report: ReportRow[] = [];

  for (const ref of sortedRefs) {
    let displayName: string;
    if (ref.shopify !== undefined) {
      displayName = ref.shopify.displayName;
    } else if (ref.seo !== undefined) {
      displayName = ref.seo.title.replace(DISPLAY_NAME_PREFIX, "");
    } else {
      displayName = ref.handle;
      problems.push(`${ref.type}:${ref.handle}: missing display name`);
    }

    const photoDates = ref.photos
      .map((photo) => photo.date)
      .filter((date) => date !== "");
    let date: string;
    let dateSource: ReportRow["dateSource"];
    if (ref.shopify !== undefined && ref.shopify.updatedAt !== "") {
      date = ref.shopify.updatedAt.slice(0, 10);
      dateSource = "shopify";
    } else if (photoDates.length > 0) {
      date = photoDates.reduce((newest, current) =>
        current > newest ? current : newest,
      );
      dateSource = "photo";
    } else if (ref.seo !== undefined && ref.seo.updatedAt !== "") {
      date = ref.seo.updatedAt.slice(0, 10);
      dateSource = "seo";
    } else {
      date = "1970-01-01";
      dateSource = "none";
      problems.push(`${ref.type}:${ref.handle}: missing date`);
    }

    const summary = ref.seo?.description;

    let mainPhoto: string | undefined;
    const mediaUrl = ref.seo?.mediaUrl;
    if (mediaUrl !== undefined) {
      const target = stripQuery(mediaUrl);
      const sortedPhotos = [...photos].sort((a, b) =>
        a.handle < b.handle ? -1 : a.handle > b.handle ? 1 : 0,
      );
      for (const photo of sortedPhotos) {
        if (stripQuery(photo.source) === target) {
          mainPhoto = photo.handle;
          break;
        }
      }
    }

    const entry: GearFile = {
      handle: ref.handle,
      type: ref.type,
      display_name: displayName,
      date,
    };
    if (summary !== undefined) entry.summary = summary;
    if (mainPhoto !== undefined) entry.main_photo = mainPhoto;
    gear.push(entry);

    report.push({
      type: ref.type,
      handle: ref.handle,
      inPlan: ref.seo !== undefined,
      inShopify: ref.shopify !== undefined,
      photoCount: ref.photos.length,
      dateSource,
    });

    if (ref.seo === undefined && ref.shopify === undefined) {
      problems.push(
        `${ref.type}:${ref.handle}: referenced by photos but not in seo or shopify`,
      );
    }
  }

  return { gear, report, problems };
}