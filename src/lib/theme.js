/** Theme palette + appearance mode helpers. Keep this file free of React imports. */

export const PALETTES = ['monochrome', 'purple', 'blue', 'orange'];
export const COLOR_MODES = ['light', 'dark', 'system'];
export const DEFAULT_PALETTE = 'monochrome';
export const DEFAULT_COLOR_MODE = 'light';

/** Swatch and browser-bar colors per palette. */
export const PALETTE_META = {
  monochrome: {
    light: { bg: '#FFFFFF', accent: '#0A0A0A', accent2: '#525252' },
    dark: { bg: '#0A0A0A', accent: '#FAFAFA', accent2: '#A3A3A3' },
    themeColor: { light: '#FFFFFF', dark: '#0A0A0A' },
  },
  purple: {
    light: { bg: '#FAF8FF', accent: '#6D28D9', accent2: '#7C3AED' },
    dark: { bg: '#120F1A', accent: '#A78BFA', accent2: '#C4B5FD' },
    themeColor: { light: '#FAF8FF', dark: '#120F1A' },
  },
  blue: {
    light: { bg: '#F6F9FE', accent: '#1D4ED8', accent2: '#0284C7' },
    dark: { bg: '#0B1220', accent: '#60A5FA', accent2: '#38BDF8' },
    themeColor: { light: '#F6F9FE', dark: '#0B1220' },
  },
  orange: {
    light: { bg: '#FFF9F5', accent: '#C2410C', accent2: '#EA580C' },
    dark: { bg: '#17110D', accent: '#FB923C', accent2: '#FDBA74' },
    themeColor: { light: '#FFF9F5', dark: '#17110D' },
  },
};

export function normalizePalette(value) {
  return PALETTES.includes(value) ? value : DEFAULT_PALETTE;
}

export function normalizeColorMode(value) {
  return COLOR_MODES.includes(value) ? value : DEFAULT_COLOR_MODE;
}

export function systemPrefersDark() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches;
}

/** Resolve 'light' | 'dark' | 'system' to 'light' | 'dark'. */
export function resolveThemeMode(colorMode) {
  const mode = normalizeColorMode(colorMode);
  if (mode === 'system') return systemPrefersDark() ? 'dark' : 'light';
  return mode;
}

export function themeColorFor(palette, resolvedMode) {
  const meta = PALETTE_META[normalizePalette(palette)] || PALETTE_META.monochrome;
  return meta.themeColor[resolvedMode === 'dark' ? 'dark' : 'light'];
}

export function swatchFor(palette, resolvedMode) {
  const meta = PALETTE_META[normalizePalette(palette)] || PALETTE_META.monochrome;
  return meta[resolvedMode === 'dark' ? 'dark' : 'light'];
}
