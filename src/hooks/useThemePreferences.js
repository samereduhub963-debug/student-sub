import { useCallback } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useQueryClient } from '@tanstack/react-query';
import { selectUi, setThemePalette, setColorMode } from '@/store/uiSlice';
import { patchProfile } from '@/store/profileSlice';
import { api } from '@/services/api';
import { normalizePalette, normalizeColorMode, resolveThemeMode } from '@/lib/theme';

/**
 * Palette + appearance actions shared by the header, onboarding and settings.
 * Local state updates instantly; the profile sync runs quietly (localStorage
 * always keeps the choice, even when the profile update is not available).
 */
export function useThemePreferences() {
  const dispatch = useDispatch();
  const qc = useQueryClient();
  const { theme, themePalette, colorMode } = useSelector(selectUi);

  const persist = useCallback(
    (patch) => {
      dispatch(patchProfile(patch));
      api
        .updateProfile(patch)
        .then(() => qc.invalidateQueries({ queryKey: ['profile'] }))
        .catch(() => {});
    },
    [dispatch, qc],
  );

  const setPalette = useCallback(
    (palette) => {
      const next = normalizePalette(palette);
      dispatch(setThemePalette(next));
      persist({ theme_palette: next });
    },
    [dispatch, persist],
  );

  const setMode = useCallback(
    (mode) => {
      const next = normalizeColorMode(mode);
      dispatch(setColorMode(next));
      persist({ color_mode: next, theme: resolveThemeMode(next) });
    },
    [dispatch, persist],
  );

  const toggleMode = useCallback(() => {
    const next = theme === 'dark' ? 'light' : 'dark';
    dispatch(setColorMode(next));
    persist({ color_mode: next, theme: next });
  }, [dispatch, persist, theme]);

  return { theme, themePalette, colorMode, setPalette, setMode, toggleMode, persist };
}

export default useThemePreferences;
