// Mobile Design System tokens synchronized with BharathMart web enterprise palette
export const light = {
  bg: '#F8FAFC',
  surface: '#FFFFFF',
  surface2: '#F1F5F9',
  border: '#E2E8F0',
  text: '#0F172A',
  textMuted: '#64748B',
  card: '#FFFFFF',
  headerBg: '#0F172A',
};

export const dark = {
  bg: '#0B1120',
  surface: '#111827',
  surface2: '#1E293B',
  border: '#273449',
  text: '#F1F5F9',
  textMuted: '#94A3B8',
  card: '#111827',
  headerBg: '#0B1120',
};

export const brand = {
  navy: '#0F172A',
  blue: '#1D4ED8',
  red: '#DC2626',
  yellow: '#F59E0B',
  purple: '#7C3AED',
  success: '#059669',
  warning: '#D97706',
  info: '#2563EB',
  accentOrange: '#F97316',
};

export const metrics = {
  radiusSm: 8,
  radiusMd: 12,
  radiusLg: 16,
  gutter: 14,
};

export function palette(mode) {
  return { ...(mode === 'dark' ? dark : light), ...brand, metrics, mode };
}
