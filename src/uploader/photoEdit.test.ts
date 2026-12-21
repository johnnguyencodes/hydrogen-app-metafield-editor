import matter from "gray-matter";
import { describe, expect, it } from "vitest";
import { editPhotoFile } from "./photoEdit";

const photo = [
  "---",
  "handle: photo-2025-10-04-007",
  "kind: photography",
  "date: 2025-10-04",
  "source: https://x/y.webp?v=1",
  'alt: ""',
  "camera: nikon-f2",
  "lens: l",
  "film: f",
  "format: full-frame",
  'iso: "200"',
  "---",
  "body text",
  "",
].join("\n");

describe("editPhotoFile", () => {
  it("adds aperture and shutter, and removes them when set to empty", () => {
    const added = editPhotoFile(photo, { aperture: "f/2.8", shutter: "1/125" });
    expect(added).toBe(photo.replace("---\nbody", "aperture: f/2.8\nshutter: 1/125\n---\nbody"));
    expect(editPhotoFile(added, { aperture: "", shutter: "" })).toBe(photo);
    expect(editPhotoFile(photo, { aperture: "" })).toBe(photo);
  });

  it("removes a key in the middle without touching its neighbours", () => {
    const text = photo.replace('iso: "200"', 'aperture: f/8\niso: "200"');
    expect(editPhotoFile(text, { aperture: "" })).toBe(photo);
  });

  it("sets alt to plain text", () => {
    expect(editPhotoFile(photo, { alt: "a red fox in the snow" })).toBe(
      photo.replace('alt: ""', "alt: a red fox in the snow"),
    );
  });

  it("quotes alt when it contains a colon, quotes and a leading #", () => {
    const value = 'a: b "q" #tag';
    const out = editPhotoFile(photo, { alt: value });
    expect(out).toBe(photo.replace('alt: ""', `alt: '${value}'`));
    expect(matter(out).data.alt).toBe(value);
  });

  it("sets alt to empty as alt: \"\"", () => {
    expect(editPhotoFile(photo.replace('alt: ""', 'alt: "old"'), { alt: "" })).toBe(
      photo,
    );
  });

  it("sets alt to non-ASCII text", () => {
    expect(editPhotoFile(photo, { alt: "héllo wörld 日本" })).toBe(
      photo.replace('alt: ""', "alt: héllo wörld 日本"),
    );
  });

  it("changing camera leaves every other byte identical", () => {
    const out = editPhotoFile(photo, { camera: "canon-r5" });
    expect(out).toBe(photo.replace("camera: nikon-f2", "camera: canon-r5"));
  });

  it("applies multiple keys at once", () => {
    const out = editPhotoFile(photo, {
      alt: "new alt",
      camera: "canon-r5",
      lens: "50mm",
    });
    expect(out).toBe(
      photo
        .replace('alt: ""', "alt: new alt")
        .replace("camera: nikon-f2", "camera: canon-r5")
        .replace("lens: l", "lens: 50mm"),
    );
  });

  it("appends a missing key just before the closing fence", () => {
    const out = editPhotoFile(photo, { plant: "rosa" });
    expect(out).toBe(photo.replace('iso: "200"\n', 'iso: "200"\nplant: rosa\n'));
  });

  it("returns the identical string for an unchanged patch", () => {
    expect(editPhotoFile(photo, {})).toBe(photo);
    expect(editPhotoFile(photo, { alt: "" })).toBe(photo);
    expect(editPhotoFile(photo, { alt: undefined })).toBe(photo);
  });

  it("keeps CRLF line endings", () => {
    const crlf = photo.replace(/\n/g, "\r\n");
    const out = editPhotoFile(crlf, { alt: "new alt", plant: "rosa" });
    expect(out).toBe(
      crlf
        .replace('alt: ""', "alt: new alt")
        .replace('iso: "200"\r\n', 'iso: "200"\r\nplant: rosa\r\n'),
    );
  });

  it("leaves the body after the fence untouched", () => {
    const out = editPhotoFile(photo, { alt: "x" });
    expect(out.slice(out.indexOf("\n---\n"))).toBe(photo.slice(photo.indexOf("\n---\n")));
  });

  it("still parses with gray-matter to the expected data", () => {
    const out = editPhotoFile(photo, { alt: "new alt", camera: "canon-r5", plant: "rosa" });
    expect(matter(out).data).toMatchObject({
      handle: "photo-2025-10-04-007",
      kind: "photography",
      // gray-matter (js-yaml) reads the unquoted date as a Date, as before.
      date: new Date("2025-10-04T00:00:00.000Z"),
      source: "https://x/y.webp?v=1",
      alt: "new alt",
      camera: "canon-r5",
      lens: "l",
      film: "f",
      format: "full-frame",
      iso: "200",
      plant: "rosa",
    });
    expect(matter(out).content).toBe(matter(photo).content);
  });

  it("throws without frontmatter or when it is not a YAML map", () => {
    expect(() => editPhotoFile("no frontmatter here", { alt: "x" })).toThrow("no frontmatter");
    expect(() => editPhotoFile("---\n- a\n- b\n---\n", { alt: "x" })).toThrow(
      "frontmatter is not a valid YAML map",
    );
  });
});