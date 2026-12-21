import { describe, expect, it } from "vitest";
import { galleryImageUrl } from "./galleryImage";

describe("galleryImageUrl", () => {
  it("returns an http(s) source unchanged", () => {
    expect(galleryImageUrl("https://cdn.shopify.com/files/a.webp")).toBe(
      "https://cdn.shopify.com/files/a.webp",
    );
  });

  it("returns an http(s) source unchanged even with a file argument", () => {
    expect(
      galleryImageUrl("https://cdn.shopify.com/files/a.webp", { url: "https://cdn.shopify.com/files/b.webp" }),
    ).toBe("https://cdn.shopify.com/files/a.webp");
  });

  it("returns a thumbs URL for a local unpushed source", () => {
    expect(galleryImageUrl("media/ready/scan.webp")).toBe("/media/thumbs/scan.webp");
  });

  it("returns a thumbs URL for a local source when file has no url", () => {
    expect(galleryImageUrl("media/ready/scan.webp", {})).toBe("/media/thumbs/scan.webp");
  });

  it("returns file.url when the photo was pushed", () => {
    expect(
      galleryImageUrl("media/ready/scan.webp", { url: "https://cdn.shopify.com/files/scan.webp" }),
    ).toBe("https://cdn.shopify.com/files/scan.webp");
  });

  it("normalizes a ./media/ready/ prefix before comparing", () => {
    expect(galleryImageUrl("./media/ready/x.webp")).toBe("/media/thumbs/x.webp");
  });

  it("encodes file names with spaces", () => {
    expect(galleryImageUrl("media/ready/My Scan 01.webp")).toBe("/media/thumbs/My%20Scan%2001.webp");
  });

  it("treats an empty url string as unpushed", () => {
    expect(galleryImageUrl("media/ready/scan.webp", { url: "" })).toBe("/media/thumbs/scan.webp");
  });
});