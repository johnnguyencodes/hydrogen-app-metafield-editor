import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseSeoSource, seoFiles } from "./gearSeo";

const FIXTURE = [
  "// header text before the first block",
  "export const nikonD850: PageSeoData = {",
  "  status: 'active',",
  "  title: 'Phoography - Nikon D850',",
  "  description: 'A high resolution DSLR',",
  "  url: 'https://example.com/d850',",
  "  relativeUrlPath: '/photography/film-and-gear/nikon-d850',",
  "  metaobjectType: 'camerabody',",
  "  updatedAt: '2025-11-26T12:53:28-08:00',",
  "  media: [",
  "    {",
  "      url: 'https://cdn.example/d850.webp',",
  "      alt: 'D850 front',",
  "    },",
  "  ],",
  "};",
  "",
  "export const nikonF2: PageSeoData = {",
  "  status: 'active',",
  "  title: 'Photography - Nikon F2',",
  "  description: 'A classic 35mm camera',",
  "  relativeUrlPath: '/photography/film-and-gear/nikon-f2',",
  "  metaobjectType: 'camerabody',",
  "  updatedAt: '2025-10-01T09:00:00-08:00',",
  "};",
].join("\n");

const MISSING_TITLE = [
  "export const nikonF2: PageSeoData = {",
  "  status: 'active',",
  "  description: 'A classic 35mm camera',",
  "  relativeUrlPath: '/photography/film-and-gear/nikon-f2',",
  "  metaobjectType: 'camerabody',",
  "  updatedAt: '2025-10-01T09:00:00-08:00',",
  "};",
].join("\n");

describe("parseSeoSource", () => {
  it("parses both blocks in file order", () => {
    const entries = parseSeoSource(FIXTURE);
    expect(entries).toHaveLength(2);
    expect(entries.map((entry) => entry.handle)).toEqual([
      "nikon-d850",
      "nikon-f2",
    ]);
  });

  it("extracts all fields from a block with media", () => {
    const [entry] = parseSeoSource(FIXTURE);
    expect(entry).toEqual({
      type: "camerabody",
      handle: "nikon-d850",
      title: "Phoography - Nikon D850",
      description: "A high resolution DSLR",
      mediaUrl: "https://cdn.example/d850.webp",
      updatedAt: "2025-11-26T12:53:28-08:00",
    });
  });

  it("leaves mediaUrl undefined for a block without media", () => {
    const entries = parseSeoSource(FIXTURE);
    expect(entries[1].mediaUrl).toBeUndefined();
    expect(entries[1]).toEqual({
      type: "camerabody",
      handle: "nikon-f2",
      title: "Photography - Nikon F2",
      description: "A classic 35mm camera",
      updatedAt: "2025-10-01T09:00:00-08:00",
    });
  });

  it("throws naming the missing field when a block lacks title", () => {
    expect(() => parseSeoSource(MISSING_TITLE)).toThrow(/title/);
  });
});

describe("seoFiles", () => {
  it("returns the four seo source paths", () => {
    expect(seoFiles("/data")).toEqual([
      path.join("/data", "photographyCameraBodySeoData.ts"),
      path.join("/data", "photographyLensSeoData.ts"),
      path.join("/data", "photographyFilmStockSeoData.ts"),
      path.join("/data", "photographyFilmFormatSeoData.ts"),
    ]);
  });
});