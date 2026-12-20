import { describe, expect, it } from "vitest";
import { appendToList } from "./appendToList";

const file = (yaml: string, body = "Body [x]\n---\ncarousel: [no]\n") =>
  `---\n${yaml}---\n${body}`;

describe("appendToList", () => {
  it.each([
    ["flow list", "carousel: [a] # keep\nx: 1\n", "carousel: [a, b, c] # keep\nx: 1\n"],
    ["empty flow list", "carousel: []\n", "carousel: [b, c]\n"],
    ["multi-line flow list", "carousel: [\n  a,\n]\n", "carousel: [\n  a, b, c,\n]\n"],
    ["block list", "carousel:\n  - a # one\nx: 1\n", "carousel:\n  - a # one\n  - b\n  - c\nx: 1\n"],
    ["unindented block list at the end", "carousel:\n- a\n", "carousel:\n- a\n- b\n- c\n"],
    ["missing key", "x: 'y'\n", "x: 'y'\ncarousel: [b, c]\n"],
    ["empty value", "carousel:\nx: 1\n", "carousel: [b, c]\nx: 1\n"],
    ["explicit null", "carousel: ~\n", "carousel: [b, c]\n"],
  ])("appends to a %s without touching anything else", (_name, before, after) => {
    expect(appendToList(file(before), "carousel", ["b", "c"])).toBe(file(after));
  });

  it("keeps CRLF line endings", () => {
    expect(appendToList("---\r\np:\r\n  - a\r\n---\r\nhi", "p", ["b"])).toBe(
      "---\r\np:\r\n  - a\r\n  - b\r\n---\r\nhi",
    );
  });

  it("does not add a value twice", () => {
    expect(appendToList(file("p: [a]\n"), "p", ["a"])).toBe(file("p: [a]\n"));
    expect(appendToList(file("p: [a]\n"), "p", ["b", "b"])).toBe(file("p: [a, b]\n"));
  });

  it("throws without frontmatter or when the key is not a list", () => {
    expect(() => appendToList("text", "p", ["a"])).toThrow("no frontmatter");
    expect(() => appendToList(file("p: a\n"), "p", ["b"])).toThrow("not a list");
  });
});
