import type { JournalEntry } from "../content/plants";
import {
  compactFields,
  jsonList,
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
  "plant",
  "date",
  "title",
  "body_html",
  "photos",
  "sort_key",
] as const;

export function toCanonical(entry: JournalEntry, lookup: GidLookup): Canonical {
  const fields = compactFields({
    plant: requireGid(lookup, "product", entry.plant, entry.handle, "plant"),
    date: entry.date,
    title: entry.title,
    body_html: entry.bodyHtml,
    photos: jsonList(
      entry.photos.map((h) => requireGid(lookup, "photo", h, entry.handle, "photos")),
    ),
    sort_key: `${entry.date} ${entry.plant}`,
  });
  return { type: "plant_journal_entry", handle: entry.handle, fields };
}

export function toInput(canonical: Canonical): MetaobjectInput {
  return metaobjectInput(canonical);
}

export const FRAGMENT = metaobjectFragment("JournalEntryMapperFields");

export function remoteToCanonical(node: MetaobjectNode): Canonical {
  return metaobjectCanonical(node, MANAGED, ["photos"]);
}