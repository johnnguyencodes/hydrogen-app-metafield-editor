import { describe, expect, it } from "vitest";
import { classifyStatus } from "./gitStatus";

describe("classifyStatus", () => {
  it("classifies a modified path by prefix", () => {
    expect(classifyStatus(" M content/photos/a.md", ["content/"])).toEqual({
      inside: ["content/photos/a.md"],
      outside: [],
    });
  });

  it("classifies untracked paths", () => {
    expect(classifyStatus("?? foo.txt", ["content/"])).toEqual({
      inside: [],
      outside: ["foo.txt"],
    });
  });

  it("uses both sides of a rename", () => {
    expect(classifyStatus("R  old.md -> content/new.md", ["content/"])).toEqual({
      inside: ["content/new.md"],
      outside: ["old.md"],
    });
  });

  it("strips surrounding quotes from paths", () => {
    expect(classifyStatus(' M "content/photos/b c.md"\n?? "quoted file.txt"', ["content/"])).toEqual(
      {
        inside: ["content/photos/b c.md"],
        outside: ["quoted file.txt"],
      },
    );
  });

  it("returns empty arrays for empty input", () => {
    expect(classifyStatus("", ["content/"])).toEqual({ inside: [], outside: [] });
  });

  it("matches an exact allowed file but not siblings", () => {
    expect(classifyStatus(" M .sync/state.json\n M .sync/other", [".sync/state.json"])).toEqual({
      inside: [".sync/state.json"],
      outside: [".sync/other"],
    });
  });

  it("treats paths with '..' segments as outside", () => {
    expect(classifyStatus("?? ../escape.txt\n M content/../secret.md", ["content/"])).toEqual({
      inside: [],
      outside: ["../escape.txt", "content/../secret.md"],
    });
  });

  it("requires a directory boundary for prefix matching", () => {
    expect(classifyStatus(" M content-x/a.md", ["content/"])).toEqual({
      inside: [],
      outside: ["content-x/a.md"],
    });
  });

  it("ignores ignored and empty lines", () => {
    expect(classifyStatus("!! ignored\n\n M content/a.md", ["content/"])).toEqual({
      inside: ["content/a.md"],
      outside: [],
    });
  });

  it("returns sorted unique arrays", () => {
    expect(
      classifyStatus("?? b.txt\n?? a.txt\n?? b.txt\n?? content/z.md", ["content/"]),
    ).toEqual({
      inside: ["content/z.md"],
      outside: ["a.txt", "b.txt"],
    });
  });
});