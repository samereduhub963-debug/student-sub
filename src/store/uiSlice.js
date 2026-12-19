import { createSlice } from '@reduxjs/toolkit';
import { localGet } from '@/lib/utils';
import {
  normalizePalette,
  normalizeColorMode,
  resolveThemeMode,
  DEFAULT_PALETTE,
  DEFAULT_COLOR_MODE,
} from '@/lib/theme';

const saved = localGet('monostudy:ui', {});

// Migrate older saves that only stored a resolved `theme` (light/dark).
const initialColorMode = saved.colorMode
  ? normalizeColorMode(saved.colorMode)
  : saved.theme === 'dark' || saved.theme === 'light'
    ? saved.theme
    : 'system';

const initialState = {
  // Resolved light/dark mode used by existing components and react-toastify.
  theme: resolveThemeMode(initialColorMode),
  // User choice: light | dark | system.
  colorMode: initialColorMode || DEFAULT_COLOR_MODE,
  // Color palette: monochrome | purple | blue | orange.
  themePalette: normalizePalette(saved.themePalette),
  language: saved.language === 'ar' ? 'ar' : 'en',
  sidebarCollapsed: Boolean(saved.sidebarCollapsed),
  commandOpen: false,
  assistantOpen: false,
  online: typeof navigator !== 'undefined' ? navigator.onLine : true,
};

const uiSlice = createSlice({
  name: 'ui',
  initialState,
  reducers: {
    setTheme(state, action) {
      const next = action.payload === 'dark' ? 'dark' : 'light';
      state.colorMode = next;
      state.theme = next;
    },
    setColorMode(state, action) {
      const mode = normalizeColorMode(action.payload);
      state.colorMode = mode;
      state.theme = resolveThemeMode(mode);
    },
    /** Re-resolve the theme when the OS color scheme changes in system mode. */
    syncSystemTheme(state) {
      if (state.colorMode === 'system') state.theme = resolveThemeMode('system');
    },
    setThemePalette(state, action) {
      state.themePalette = normalizePalette(action.payload);
    },
    toggleTheme(state) {
      const next = state.theme === 'dark' ? 'light' : 'dark';
      state.colorMode = next;
      state.theme = next;
    },
    setLanguage(state, action) {
      state.language = action.payload === 'ar' ? 'ar' : 'en';
    },
    toggleLanguage(state) {
      state.language = state.language === 'ar' ? 'en' : 'ar';
    },
    toggleSidebar(state) {
      state.sidebarCollapsed = !state.sidebarCollapsed;
    },
    setCommandOpen(state, action) {
      state.commandOpen = Boolean(action.payload);
    },
    setAssistantOpen(state, action) {
      state.assistantOpen = Boolean(action.payload);
    },
    setOnline(state, action) {
      state.online = Boolean(action.payload);
    },
  },
});

export const {
  setTheme,
  setColorMode,
  syncSystemTheme,
  setThemePalette,
  toggleTheme,
  setLanguage,
  toggleLanguage,
  toggleSidebar,
  setCommandOpen,
  setAssistantOpen,
  setOnline,
} = uiSlice.actions;

export const selectUi = (state) => state.ui;
export const selectPalette = (state) => state.ui.themePalette || DEFAULT_PALETTE;
export const selectColorMode = (state) => state.ui.colorMode || DEFAULT_COLOR_MODE;
export default uiSlice.reducer;
