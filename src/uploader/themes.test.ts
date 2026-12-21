import { describe, expect, it } from 'vitest';
import { contrastRatio, contrastText, mixHex } from './contrast';
import { DEFAULT_THEME_ID, THEMES, findTheme } from './themes';

describe('themes', () => {
  it('has exactly 16 themes', () => {
    expect(THEMES).toHaveLength(16);
  });

  it('has no transit theme (case-insensitive id or label)', () => {
    for (const theme of THEMES) {
      expect(theme.id.toLowerCase()).not.toBe('transit');
      expect(theme.label.toLowerCase()).not.toBe('transit');
    }
  });

  it('has a midnight theme and DEFAULT_THEME_ID is midnight', () => {
    expect(findTheme(DEFAULT_THEME_ID).id).toBe('midnight');
    expect(DEFAULT_THEME_ID).toBe('midnight');
    expect(THEMES.some((theme) => theme.id === 'midnight')).toBe(true);
  });

  it('has unique ids', () => {
    const ids = THEMES.map((theme) => theme.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('every theme has hex colors', () => {
    const hex = /^#[0-9a-f]{6}$/;
    for (const theme of THEMES) {
      expect(theme.bg).toMatch(hex);
      expect(theme.accent).toMatch(hex);
      expect(theme.sub).toMatch(hex);
      expect(theme.text).toMatch(hex);
      expect(theme.danger).toMatch(hex);
      expect(theme.ok).toMatch(hex);
    }
  });

  it('findTheme finds known themes', () => {
    expect(findTheme('nord').id).toBe('nord');
  });

  it('findTheme falls back to midnight for unknown/null ids', () => {
    expect(findTheme('nope').id).toBe('midnight');
    expect(findTheme(null).id).toBe('midnight');
    expect(findTheme(undefined).id).toBe('midnight');
    expect(findTheme('transit').id).toBe('midnight');
  });

  // Surfaces mirror the color-mix() percentages in public/index.html.
  it('every theme reaches WCAG AA 4.5:1 for the text it is used for', () => {
    const AA = 4.5;
    for (const theme of THEMES) {
      const panel = mixHex(theme.bg, theme.text, 6);
      const field = mixHex(theme.bg, theme.text, 8);
      const btn = mixHex(theme.bg, theme.text, 12);
      const btnHi = mixHex(theme.bg, theme.text, 19);
      const accentSoft = mixHex(theme.bg, theme.accent, 25);
      const checks: [string, string, string][] = [
        ['text on bg', theme.text, theme.bg],
        ['text on panel', theme.text, panel],
        ['text on field', theme.text, field],
        ['text on btn', theme.text, btn],
        ['text on btn-hi', theme.text, btnHi],
        ['text on accent-soft', theme.text, accentSoft],
        ['accent on bg', theme.accent, theme.bg],
        ['accent on panel', theme.accent, panel],
        ['sub on bg', theme.sub, theme.bg],
        ['sub on panel', theme.sub, panel],
        ['sub on field', theme.sub, field],
        ['danger on bg', theme.danger, theme.bg],
        ['danger on panel', theme.danger, panel],
        ['danger on field', theme.danger, field],
        ['ok on bg', theme.ok, theme.bg],
        ['ok on panel', theme.ok, panel],
        ['ok on field', theme.ok, field],
        ['on-accent text on accent', contrastText(theme.accent), theme.accent]
      ];
      for (const [name, fg, bg] of checks) {
        expect(contrastRatio(fg, bg), `${theme.id}: ${name}`).toBeGreaterThanOrEqual(AA);
      }
    }
  });
});
