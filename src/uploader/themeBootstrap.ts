import { contrastText } from "./contrast";
import { DEFAULT_THEME_ID, THEMES } from "./themes";

export const THEME_STORAGE_KEY = "uploader.theme";
export const THEME_PLACEHOLDER = "<!--THEME_BOOTSTRAP-->";

// What the page needs per theme. The text colour on the accent is picked here by real WCAG
// contrast (black or white, whichever is higher), so the browser never guesses.
export function browserThemes() {
  return THEMES.map((t) => ({
    id: t.id,
    label: t.label,
    bg: t.bg,
    accent: t.accent,
    sub: t.sub,
    text: t.text,
    danger: t.danger,
    ok: t.ok,
    onAccent: contrastText(t.accent),
    scheme: contrastText(t.bg) === "#000000" ? "light" : "dark",
  }));
}

// An inline <script> for <head>: it applies the saved theme before the first paint and exposes
// window.uploaderTheme for the Settings tab.
export function themeScript(): string {
  const data = JSON.stringify(browserThemes()).replace(/</g, "\\u003c");
  return `(function () {
  var KEY = ${JSON.stringify(THEME_STORAGE_KEY)}, DEFAULT_ID = ${JSON.stringify(DEFAULT_THEME_ID)}, THEMES = ${data};
  function find(id) {
    for (var i = 0; i < THEMES.length; i++) if (THEMES[i].id === id) return THEMES[i];
    for (var j = 0; j < THEMES.length; j++) if (THEMES[j].id === DEFAULT_ID) return THEMES[j];
    return THEMES[0];
  }
  function saved() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function apply(id) {
    var t = find(id), s = document.documentElement.style;
    s.setProperty("--bg", t.bg); s.setProperty("--accent", t.accent); s.setProperty("--sub", t.sub);
    s.setProperty("--text", t.text); s.setProperty("--danger", t.danger); s.setProperty("--ok", t.ok); s.setProperty("--on-accent", t.onAccent);
    s.setProperty("color-scheme", t.scheme);
    return t.id;
  }
  var current = apply(saved());
  window.uploaderTheme = {
    themes: THEMES,
    current: function () { return current; },
    set: function (id) {
      current = apply(id);
      try { localStorage.setItem(KEY, current); } catch (e) { /* private mode: still applies for this visit */ }
      return current;
    }
  };
})();`;
}

export function withThemeBootstrap(html: string): string {
  return html.replace(THEME_PLACEHOLDER, () => `<script>${themeScript()}</script>`);
}
