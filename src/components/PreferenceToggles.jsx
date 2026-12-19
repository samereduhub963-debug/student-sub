import { useDispatch, useSelector } from 'react-redux';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Moon, Sun, Languages } from 'lucide-react';
import { selectUi, setLanguage } from '@/store/uiSlice';
import { patchProfile } from '@/store/profileSlice';
import { api } from '@/services/api';
import { useThemePreferences } from '@/hooks/useThemePreferences';
import { cn } from '@/lib/utils';

export function ThemeToggle({ className, showLabel = false }) {
  const { t } = useTranslation();
  const { theme, toggleMode: onClick } = useThemePreferences();
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={t('nav.toggleTheme')}
      title={t('nav.toggleTheme')}
      className={cn(
        'inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border bg-background px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        className,
      )}
    >
      {theme === 'dark' ? <Sun className="h-4 w-4" strokeWidth={1.8} /> : <Moon className="h-4 w-4" strokeWidth={1.8} />}
      {showLabel ? <span>{theme === 'dark' ? t('common.light') : t('common.dark')}</span> : null}
    </button>
  );
}

export function LanguageToggle({ className, showLabel = false }) {
  const dispatch = useDispatch();
  const { language } = useSelector(selectUi);
  const qc = useQueryClient();
  const { t } = useTranslation();
  const next = language === 'ar' ? 'en' : 'ar';
  const onClick = () => {
    dispatch(setLanguage(next));
    dispatch(patchProfile({ language: next }));
    api.updateProfile({ language: next }).then(() => qc.invalidateQueries({ queryKey: ['profile'] })).catch(() => {});
  };
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={t('nav.toggleLanguage')}
      title={t('nav.toggleLanguage')}
      className={cn(
        'inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border bg-background px-2.5 text-xs font-semibold text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        className,
      )}
    >
      <Languages className="h-4 w-4" strokeWidth={1.8} />
      {showLabel ? <span>{next === 'ar' ? 'العربية' : 'English'}</span> : <span>{next === 'ar' ? 'ع' : 'EN'}</span>}
    </button>
  );
}
