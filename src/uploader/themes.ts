export type Theme = {
  id: string;
  label: string;
  bg: string;
  accent: string;
  sub: string;
  text: string;
};

export const DEFAULT_THEME_ID = 'midnight';

export const THEMES: readonly Theme[] = [
  { id: 'midnight', label: 'Midnight', bg: '#111111', accent: '#3d6af2', sub: '#999999', text: '#eeeeee' },
  { id: 'serika-dark', label: 'Serika dark', bg: '#323437', accent: '#e2b714', sub: '#8a8c8f', text: '#d1d0c5' },
  { id: 'carbon', label: 'Carbon', bg: '#313131', accent: '#f66e0d', sub: '#8a8a8a', text: '#f5e6c8' },
  { id: 'dracula', label: 'Dracula', bg: '#282a36', accent: '#bd93f9', sub: '#8b93b8', text: '#f8f8f2' },
  { id: 'nord', label: 'Nord', bg: '#242933', accent: '#88c0d0', sub: '#929aaa', text: '#d8dee9' },
  { id: 'gruvbox', label: 'Gruvbox', bg: '#282828', accent: '#d79921', sub: '#a89984', text: '#ebdbb2' },
  { id: 'monokai', label: 'Monokai', bg: '#272822', accent: '#a6e22e', sub: '#9a9783', text: '#f8f8f2' },
  { id: 'solarized', label: 'Solarized dark', bg: '#002b36', accent: '#2aa198', sub: '#7c9299', text: '#cdd6d6' },
  { id: 'tokyo-night', label: 'Tokyo night', bg: '#1a1b26', accent: '#7aa2f7', sub: '#7f88b3', text: '#c0caf5' },
  { id: 'catppuccin', label: 'Catppuccin', bg: '#1e1e2e', accent: '#cba6f7', sub: '#9399b2', text: '#cdd6f4' },
  { id: 'rose-pine', label: 'Rosé pine', bg: '#191724', accent: '#ebbcba', sub: '#908caa', text: '#e0def4' },
  { id: '8008', label: '8008', bg: '#333a45', accent: '#f44c7f', sub: '#939eae', text: '#e9ecf0' },
  { id: 'olivia', label: 'Olivia', bg: '#1c1b1d', accent: '#deaf9d', sub: '#9a8f8c', text: '#f2efed' },
  { id: 'matrix', label: 'Matrix', bg: '#000000', accent: '#15ff00', sub: '#3f9a3a', text: '#d1ffcd' },
  { id: 'serika-light', label: 'Serika light', bg: '#e1e1e3', accent: '#c79a00', sub: '#7d8086', text: '#323437' },
  { id: 'paper', label: 'Paper', bg: '#eeeeee', accent: '#444444', sub: '#8a8a8a', text: '#333333' }
];

export function findTheme(id: string | null | undefined): Theme {
  return THEMES.find((theme) => theme.id === id) ?? THEMES.find((theme) => theme.id === DEFAULT_THEME_ID)!;
}