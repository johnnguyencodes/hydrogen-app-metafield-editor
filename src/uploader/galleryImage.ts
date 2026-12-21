import path from "node:path";

// Resolve the one image URL to render per gallery photo from its frontmatter source.
export function galleryImageUrl(source: string, file?: { url?: string }): string {
  const normalized = path.posix.normalize(source);
  const prefix = "media/ready/";
  if (!normalized.startsWith(prefix)) return source;

  const url = file?.url;
  if (typeof url === "string" && url !== "") return url;

  const name = normalized.slice(prefix.length);
  return "/media/thumbs/" + encodeURIComponent(name);
}