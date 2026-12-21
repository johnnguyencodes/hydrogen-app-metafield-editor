export type Theme = {
  id: string;
  label: string;
  bg: string;
  accent: string;
  sub: string;
  text: string;
  danger: string;
  ok: string;
};

export const DEFAULT_THEME_ID = 'midnight';

export const THEMES: readonly Theme[] = [
  { id: 'midnight', label: 'Midnight', bg: '#111111', accent: '#5a80f4', sub: '#999999', text: '#eeeeee', danger: '#e85d61', ok: '#2da44e' },
  { id: 'serika-dark', label: 'Serika dark', bg: '#323437', accent: '#e2b714', sub: '#abadaf', text: '#d1d0c5', danger: '#f09396', ok: '#36c65e' },
  { id: 'carbon', label: 'Carbon', bg: '#313131', accent: '#f88c3f', sub: '#acacac', text: '#f5e6c8', danger: '#f09295', ok: '#36c55e' },
  { id: 'dracula', label: 'Dracula', bg: '#282a36', accent: '#bd93f9', sub: '#9ea5c4', text: '#f8f8f2', danger: '#ee898c', ok: '#34be5a' },
  { id: 'nord', label: 'Nord', bg: '#242933', accent: '#88c0d0', sub: '#9ba2b1', text: '#d8dee9', danger: '#ed8285', ok: '#32b858' },
  { id: 'gruvbox', label: 'Gruvbox', bg: '#282828', accent: '#d79921', sub: '#ad9e8b', text: '#ebdbb2', danger: '#ed8084', ok: '#32b757' },
  { id: 'monokai', label: 'Monokai', bg: '#272822', accent: '#a6e22e', sub: '#a6a492', text: '#f8f8f2', danger: '#ee8487', ok: '#33ba58' },
  { id: 'solarized', label: 'Solarized dark', bg: '#002b36', accent: '#2caaa0', sub: '#8ea1a7', text: '#cdd6d6', danger: '#ec7d80', ok: '#31b456' },
  { id: 'tokyo-night', label: 'Tokyo night', bg: '#1a1b26', accent: '#7aa2f7', sub: '#8790b8', text: '#c0caf5', danger: '#ea696d', ok: '#2ea750' },
  { id: 'catppuccin', label: 'Catppuccin', bg: '#1e1e2e', accent: '#cba6f7', sub: '#9399b2', text: '#cdd6f4', danger: '#eb7175', ok: '#2fac52' },
  { id: 'rose-pine', label: 'Rosé pine', bg: '#191724', accent: '#ebbcba', sub: '#928eab', text: '#e0def4', danger: '#e9676b', ok: '#2da64f' },
  { id: '8008', label: '8008', bg: '#333a45', accent: '#f996b4', sub: '#b1b9c4', text: '#e9ecf0', danger: '#f2a3a6', ok: '#50cf73' },
  { id: 'olivia', label: 'Olivia', bg: '#1c1b1d', accent: '#deaf9d', sub: '#9d9390', text: '#f2efed', danger: '#ea6e71', ok: '#2faa51' },
  { id: 'matrix', label: 'Matrix', bg: '#000000', accent: '#15ff00', sub: '#3f9a3a', text: '#d1ffcd', danger: '#e5484d', ok: '#2da44e' },
  { id: 'serika-light', label: 'Serika light', bg: '#e1e1e3', accent: '#735900', sub: '#585a5f', text: '#323437', danger: '#b2191e', ok: '#1c6731' },
  { id: 'paper', label: 'Paper', bg: '#eeeeee', accent: '#444444', sub: '#616161', text: '#333333', danger: '#c01b21', ok: '#1f6f35' }
];

export function findTheme(id: string | null | undefined): Theme {
  return THEMES.find((theme) => theme.id === id) ?? THEMES.find((theme) => theme.id === DEFAULT_THEME_ID)!;
}