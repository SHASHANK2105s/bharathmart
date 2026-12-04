// Mirrors frontend/tailwind.config.js's `brand` / `dark` color groups, so
// the mobile app reads as the same product as the (now dark-by-default)
// web app instead of a separately-designed light-only screen.
export const light = {
  bg: '#F7F8FA',
  surface: '#FFFFFF',
  surface2: '#F1F3F6',
  border: '#E1E4EA',
  text: '#1F2430',
  textMuted: '#6B7280',
  card: '#FFFFFF',
};

export const dark = {
  bg: '#0B0F1A',
  surface: '#131A2B',
  surface2: '#1B2438',
  border: '#2A3550',
  text: '#E7EAF3',
  textMuted: '#96A0B8',
  card: '#131A2B',
};

// Brand accents stay constant across both themes (same as the web app's
// tailwind `brand.blue`/`brand.red` etc. — only the *surfaces* change
// between light/dark, not the brand palette itself).
export const brand = {
  blue: '#1A3FA0',
  red: '#E63946',
  yellow: '#FFC93C',
  purple: '#6C3EC9',
};

export function palette(mode) {
  return { ...(mode === 'dark' ? dark : light), ...brand, mode };
}
