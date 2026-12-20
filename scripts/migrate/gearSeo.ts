import path from "node:path";
import type { GearType, SeoEntry } from "./gearBuild";

const BLOCK_SPLIT = /^export const \w+: PageSeoData = \{/m;
const REQUIRED_FIELDS = [
  "title",
  "relativeUrlPath",
  "metaobjectType",
  "updatedAt",
] as const;

function field(block: string, name: string): string | undefined {
  const match = block.match(new RegExp(`^[ \\t]*${name}:\\s*'([^']*)'`, "m"));
  return match === null ? undefined : match[1];
}

function firstMediaUrl(block: string): string | undefined {
  const mediaStart = block.search(/media:\s*\[/);
  if (mediaStart === -1) return undefined;
  const match = block.slice(mediaStart).match(/url:\s*'([^']*)'/);
  return match === null ? undefined : match[1];
}

function required(
  values: Record<string, string | undefined>,
  name: string,
): string {
  const value = values[name];
  if (value === undefined) {
    throw new Error(`Missing field '${name}' in SEO source`);
  }
  return value;
}

export function parseSeoSource(source: string): SeoEntry[] {
  return source.split(BLOCK_SPLIT).slice(1).map((block) => {
    const values: Record<string, string | undefined> = {
      title: field(block, "title"),
      description: field(block, "description"),
      relativeUrlPath: field(block, "relativeUrlPath"),
      metaobjectType: field(block, "metaobjectType"),
      updatedAt: field(block, "updatedAt"),
    };
    for (const name of REQUIRED_FIELDS) {
      required(values, name);
    }
    const relativeUrlPath = required(values, "relativeUrlPath");
    const entry: SeoEntry = {
      type: required(values, "metaobjectType") as GearType,
      handle: relativeUrlPath.slice(relativeUrlPath.lastIndexOf("/") + 1),
      title: required(values, "title"),
      description: values.description ?? "",
      updatedAt: required(values, "updatedAt"),
    };
    const mediaUrl = firstMediaUrl(block);
    if (mediaUrl !== undefined) entry.mediaUrl = mediaUrl;
    return entry;
  });
}

export function seoFiles(dir: string): string[] {
  return [
    path.join(dir, "photographyCameraBodySeoData.ts"),
    path.join(dir, "photographyLensSeoData.ts"),
    path.join(dir, "photographyFilmStockSeoData.ts"),
    path.join(dir, "photographyFilmFormatSeoData.ts"),
  ];
}