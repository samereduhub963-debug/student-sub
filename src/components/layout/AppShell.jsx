import { useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { Sidebar } from './Sidebar';
import { MobileHeader, MobileNav, TimerDock } from './MobileChrome';
import { CommandPalette } from './CommandPalette';
import { AssistantLayer } from '@/components/assistant/AssistantPanel';
import { selectUi, setCommandOpen, setOnline, setAssistantOpen } from '@/store/uiSlice';
import { applyDocumentLanguage, applyDocumentTheme } from '@/i18n';
import { notify } from '@/lib/notify';
import { useTimerEngine } from '@/hooks/useTimerEngine';
import { cn } from '@/lib/utils';

export function AppShell() {
  const dispatch = useDispatch();
  const location = useLocation();
  const { t, i18n } = useTranslation();
  const { theme, themePalette, colorMode, language, sidebarCollapsed } = useSelector(selectUi);

  useTimerEngine();

  useEffect(() => {
    applyDocumentTheme(theme, themePalette, colorMode);
    applyDocumentLanguage(language);
    if (i18n.language !== language) i18n.changeLanguage(language);
    document.title = `${t(`nav.${routeKey(location.pathname)}`)} · MonoStudy AI`;
  }, [theme, themePalette, colorMode, language, i18n, t, location.pathname]);

  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        // Ctrl/Cmd+K opens the site-wide AI Assistant. Shift adds the command palette.
        if (e.shiftKey) dispatch(setCommandOpen(true));
        else dispatch(setAssistantOpen(true));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dispatch]);

  useEffect(() => {
    const goOnline = () => {
      dispatch(setOnline(true));
      notify.success(t('toasts.online'), { toastId: 'net-status' });
    };
    const goOffline = () => {
      dispatch(setOnline(false));
      notify.warning(t('toasts.offline'), { toastId: 'net-status', autoClose: 4500 });
    };
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, [dispatch, t]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
  }, [location.pathname]);

  return (
    <div className="min-h-dvh bg-background">
      <Sidebar />
      <MobileHeader />
      <div className={cn('md:ps-60', sidebarCollapsed && 'md:ps-[68px]')}>
        <main className="mx-auto w-full max-w-6xl px-4 pb-28 pt-5 sm:px-6 md:px-8 md:pb-12 md:pt-8">
          <Outlet />
        </main>
      </div>
      <MobileNav />
      <TimerDock />
      <CommandPalette />
      <AssistantLayer />
    </div>
  );
}

function routeKey(pathname) {
  if (pathname.startsWith('/subjects')) return 'subjects';
  if (pathname.startsWith('/quizzes')) return 'quizzes';
  if (pathname.startsWith('/analytics')) return 'analytics';
  if (pathname.startsWith('/schedule')) return 'schedule';
  if (pathname.startsWith('/rewards')) return 'rewards';
  if (pathname.startsWith('/settings')) return 'settings';
  return 'dashboard';
}

export default AppShell;
