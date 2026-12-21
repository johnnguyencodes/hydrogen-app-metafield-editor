import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { contrastRatio } from "./contrast";
import { THEMES } from "./themes";
import { THEME_PLACEHOLDER, THEME_STORAGE_KEY, browserThemes, themeScript, withThemeBootstrap } from "./themeBootstrap";

function run(saved: string | null, opts: { throwing?: boolean } = {}) {
  const vars: Record<string, string> = {};
  const store: Record<string, string> = saved === null ? {} : { [THEME_STORAGE_KEY]: saved };
  const win: Record<string, unknown> = {};
  const localStorage = {
    getItem: (k: string) => {
      if (opts.throwing) throw new Error("blocked");
      return k in store ? store[k] : null;
    },
    setItem: (k: string, v: string) => {
      if (opts.throwing) throw new Error("blocked");
      store[k] = v;
    },
  };
  const ctx = { window: win, localStorage, document: { documentElement: { style: { setProperty: (k: string, v: string) => (vars[k] = v) } } } };
  runInNewContext(themeScript(), ctx);
  return { vars, store, api: win.uploaderTheme as { current(): string; set(id: string): string; themes: unknown[] } };
}

describe("browserThemes", () => {
  it("picks the on-accent colour with the higher contrast for every theme", () => {
    for (const t of browserThemes()) {
      const other = t.onAccent === "#000000" ? "#ffffff" : "#000000";
      expect(contrastRatio(t.onAccent, t.accent)).toBeGreaterThanOrEqual(contrastRatio(other, t.accent));
    }
  });
  it("marks the light themes as light", () => {
    const light = browserThemes().filter((t) => t.scheme === "light").map((t) => t.id);
    expect(light).toEqual(["serika-light", "paper"]);
  });
  it("covers every theme", () => expect(browserThemes()).toHaveLength(THEMES.length));
});

describe("themeScript", () => {
  it("applies Midnight when nothing is saved", () => {
    const { vars, api, store } = run(null);
    expect(api.current()).toBe("midnight");
    expect(vars["--bg"]).toBe("#111111");
    expect(store).toEqual({});
  });
  it("applies the saved theme", () => {
    const { vars, api } = run("serika-light");
    expect(api.current()).toBe("serika-light");
    expect(vars["--bg"]).toBe("#e1e1e3");
    expect(vars["color-scheme"]).toBe("light");
    expect(vars["--on-accent"]).toBe("#000000");
  });
  it("falls back to Midnight for an unknown or removed theme", () => {
    expect(run("transit").api.current()).toBe("midnight");
    expect(run("nope").api.current()).toBe("midnight");
  });
  it("set() applies and saves under uploader.theme", () => {
    const { vars, api, store } = run(null);
    expect(api.set("nord")).toBe("nord");
    expect(vars["--accent"]).toBe("#88c0d0");
    expect(store["uploader.theme"]).toBe("nord");
  });
  it("still works when localStorage is blocked", () => {
    const { api, vars } = run(null, { throwing: true });
    expect(api.set("paper")).toBe("paper");
    expect(vars["--bg"]).toBe("#eeeeee");
  });
});

describe("withThemeBootstrap", () => {
  it("replaces the placeholder with the script, once", () => {
    const out = withThemeBootstrap(`<head>${THEME_PLACEHOLDER}</head>`);
    expect(out).not.toContain(THEME_PLACEHOLDER);
    expect(out).toContain("window.uploaderTheme");
  });
  it("leaves html without the placeholder alone", () => expect(withThemeBootstrap("<p>x</p>")).toBe("<p>x</p>"));
});
