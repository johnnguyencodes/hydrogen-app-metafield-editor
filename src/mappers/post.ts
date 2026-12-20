import type { Post } from "../content/posts";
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
  "title",
  "section",
  "date",
  "excerpt",
  "hero_photo",
  "photos",
  "blocks",
  "tags",
  "seo_description",
  "sort_key",
] as const;

export function toCanonical(post: Post, lookup: GidLookup): Canonical {
  const fields = compactFields({
    title: post.title,
    section: post.section,
    date: post.date,
    excerpt: post.excerpt,
    hero_photo: requireGid(lookup, "photo", post.hero, post.handle, "hero"),
    photos: jsonList(
      post.photos.map((h) => requireGid(lookup, "photo", h, post.handle, "photos")),
    ),
    blocks: jsonList(post.blocks),
    tags: jsonList(post.tags),
    seo_description: post.seo_description,
    sort_key: `${post.date} ${post.slug}`,
  });
  return {
    type: "post",
    handle: post.handle,
    fields,
    status: post.draft ? "DRAFT" : "ACTIVE",
  };
}

export function toInput(canonical: Canonical): MetaobjectInput {
  return metaobjectInput(canonical);
}

export const FRAGMENT = metaobjectFragment("PostMapperFields", true);

export function remoteToCanonical(node: MetaobjectNode): Canonical {
  return metaobjectCanonical(node, MANAGED, ["photos", "blocks", "tags"]);
}