import type { Gear } from "../content/gear";
import {
  compactFields,
  metaobjectCanonical,
  metaobjectFragment,
  metaobjectInput,
  requireGid,
} from "./shared";
import type {
  Canonical,
  GidLookup,
  MetaobjectInput,
  MetaobjectNode,
} from "./shared";

export const MANAGED = [
  "display_name",
  "summary",
  "body_html",
  "main_photo",
  "sort_order",
  "date",
] as const;

export function toCanonical(gear: Gear, lookup: GidLookup): Canonical {
  const fields = compactFields({
    display_name: gear.display_name,
    summary: gear.summary,
    body_html: gear.bodyHtml,
    main_photo: gear.main_photo
      ? requireGid(lookup, "photo", gear.main_photo, gear.handle, "main_photo")
      : undefined,
    sort_order: gear.sort_order,
    date: gear.date,
  });
  // Gear has no drafts: every entry is published.
  return { type: gear.type, handle: gear.handle, fields, status: "ACTIVE" };
}

export function toInput(canonical: Canonical): MetaobjectInput {
  return metaobjectInput(canonical);
}

export const FRAGMENT = metaobjectFragment("GearMapperFields", true);

export function remoteToCanonical(node: MetaobjectNode): Canonical {
  return metaobjectCanonical(node, MANAGED);
}