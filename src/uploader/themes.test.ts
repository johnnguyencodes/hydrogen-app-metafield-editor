import { describe, expect, it } from 'vitest';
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
});