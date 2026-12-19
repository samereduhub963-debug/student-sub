import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './en';
import ar from './ar';
import { localGet } from '@/lib/utils';
import { normalizePalette, themeColorFor, resolveThemeMode } from '@/lib/theme';

const saved = localGet('monostudy:ui', {});
const initialLanguage = saved.language === 'ar' ? 'ar' : 'en';

i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, ar: { translation: ar } },
  lng: initialLanguage,
  fallbackLng: 'en',
  supportedLngs: ['en', 'ar'],
  interpolation: { escapeValue: false },
  returnNull: false,
});

export function applyDocumentLanguage(language) {
  const lang = language === 'ar' ? 'ar' : 'en';
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
}

/**
 * Apply the active palette and appearance to <html>.
 * `colorMode` may be 'light' | 'dark' | 'system'. `theme` is the resolved
 * light/dark value so callers that only know the resolved mode still work.
 */
export function applyDocumentTheme(theme, palette, colorMode) {
  const root = document.documentElement;
  const mode = colorMode ? resolveThemeMode(colorMode) : theme === 'dark' ? 'dark' : 'light';
  const pal = normalizePalette(palette);

  root.classList.toggle('dark', mode === 'dark');
  root.setAttribute('data-theme-palette', pal);
  root.setAttribute('data-theme-mode', mode);
  root.style.colorScheme = mode;

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', themeColorFor(pal, mode));
}

export default i18n;
