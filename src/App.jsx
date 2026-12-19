import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { isSupabaseConfigured, isDemoMode, supabase } from '@/lib/supabase';
import { queryClient } from '@/lib/queryClient';
import { selectUi, setThemePalette, setColorMode, syncSystemTheme } from '@/store/uiSlice';
import { localGet } from '@/lib/utils';
import { clearProfile } from '@/store/profileSlice';
import { applyDocumentLanguage, applyDocumentTheme } from '@/i18n';
import { useProfile } from '@/hooks/queries';
import { AppShell } from '@/components/layout/AppShell';
import { ToastHost } from '@/components/ToastHost';
import { Spinner } from '@/components/ui/feedback';
import SetupNotice from '@/pages/SetupNotice';

const AuthPage = lazy(() => import('@/pages/AuthPage'));
const OnboardingPage = lazy(() => import('@/pages/OnboardingPage'));
const DashboardPage = lazy(() => import('@/pages/DashboardPage'));
const SubjectsPage = lazy(() => import('@/pages/SubjectsPage'));
const SubjectDetailPage = lazy(() => import('@/pages/SubjectDetailPage'));
const QuizzesPage = lazy(() => import('@/pages/QuizzesPage'));
const QuizRunPage = lazy(() => import('@/pages/QuizRunPage'));
const AnalyticsPage = lazy(() => import('@/pages/AnalyticsPage'));
const SchedulePage = lazy(() => import('@/pages/SchedulePage'));
const RewardsPage = lazy(() => import('@/pages/RewardsPage'));
const SettingsPage = lazy(() => import('@/pages/SettingsPage'));
const NotFoundPage = lazy(() => import('@/pages/NotFoundPage'));

function FullScreenLoader() {
  return (
    <div className="grid min-h-dvh place-items-center bg-background">
      <div className="flex flex-col items-center gap-3">
        <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary text-sm font-extrabold text-primary-foreground">M</span>
        <Spinner className="h-4 w-4 text-muted-foreground" />
      </div>
    </div>
  );
}

function RouteLoader() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center">
      <Spinner className="h-5 w-5 text-muted-foreground" />
    </div>
  );
}

// Snapshot of the local preference before Redux writes anything, so a device
// with its own saved palette is never overwritten by the profile defaults.
const localUiSnapshot = localGet('monostudy:ui', {});

/** Gate that sends new accounts to onboarding until their profile is complete. */
function ProtectedShell() {
  const dispatch = useDispatch();
  const { profile, isLoading, isError } = useProfile();
  const location = useLocation();
  const hydratedRef = useRef(null);

  // Restore palette / appearance from the profile on a fresh device.
  useEffect(() => {
    if (!profile?.id || hydratedRef.current === profile.id) return;
    hydratedRef.current = profile.id;
    if (!localUiSnapshot.themePalette && profile.theme_palette) {
      dispatch(setThemePalette(profile.theme_palette));
    }
    if (!localUiSnapshot.colorMode && !localUiSnapshot.theme && profile.color_mode) {
      dispatch(setColorMode(profile.color_mode));
    }
  }, [profile, dispatch]);
  if (isLoading && !profile) return <FullScreenLoader />;
  if (isError && !profile) {
    return (
      <div className="grid min-h-dvh place-items-center p-6 text-center">
        <div className="card-mono max-w-sm p-6">
          <p className="text-sm font-semibold">Could not load your profile.</p>
          <p className="mt-1 text-sm text-muted-foreground">Check your connection and reload the page.</p>
        </div>
      </div>
    );
  }
  if (profile && !profile.onboarding_complete && location.pathname !== '/onboarding') {
    return <Navigate to="/onboarding" replace />;
  }
  return <AppShell />;
}

function AppRoutes() {
  return (
    <Suspense fallback={<FullScreenLoader />}>
      <Routes>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="/onboarding" element={<OnboardingPage />} />
        <Route element={<ProtectedShell />}>
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/subjects" element={<SubjectsPage />} />
          <Route path="/subjects/:id" element={<SubjectDetailPage />} />
          <Route path="/quizzes" element={<QuizzesPage />} />
          <Route path="/quizzes/run" element={<QuizRunPage />} />
          <Route path="/analytics" element={<AnalyticsPage />} />
          <Route path="/schedule" element={<SchedulePage />} />
          <Route path="/rewards" element={<RewardsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </Suspense>
  );
}

export default function App() {
  const dispatch = useDispatch();
  const { theme, themePalette, colorMode, language } = useSelector(selectUi);
  const { i18n } = useTranslation();
  const configured = isSupabaseConfigured;
  const [demo, setDemo] = useState(() => isDemoMode());
  const [session, setSession] = useState(null);
  const [authLoading, setAuthLoading] = useState(configured && !isDemoMode());

  // React to demo enter/exit (same tab event + cross-tab storage event).
  useEffect(() => {
    const syncDemo = () => setDemo(isDemoMode());
    window.addEventListener('monostudy:demo-change', syncDemo);
    window.addEventListener('storage', syncDemo);
    return () => {
      window.removeEventListener('monostudy:demo-change', syncDemo);
      window.removeEventListener('storage', syncDemo);
    };
  }, []);

  useEffect(() => {
    applyDocumentTheme(theme, themePalette, colorMode);
    applyDocumentLanguage(language);
    if (i18n.language !== language) i18n.changeLanguage(language);
  }, [theme, themePalette, colorMode, language, i18n]);

  // Follow the OS color scheme while appearance mode is "system".
  useEffect(() => {
    if (colorMode !== 'system') return undefined;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => dispatch(syncSystemTheme());
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, [colorMode, dispatch]);

  useEffect(() => {
    if (!configured || !supabase || demo) {
      setAuthLoading(false);
      return undefined;
    }
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session || null);
      setAuthLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession || null);
      setAuthLoading(false);
      if (event === 'SIGNED_OUT') {
        dispatch(clearProfile());
        queryClient.clear();
      }
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [configured, demo, dispatch]);

  let content;
  if (!configured && !demo) {
    content = <SetupNotice />;
  } else if (configured && !demo) {
    if (authLoading) content = <FullScreenLoader />;
    else if (!session) content = <Suspense fallback={<FullScreenLoader />}><AuthPage /></Suspense>;
    else content = <AppRoutes />;
  } else {
    content = <AppRoutes />;
  }

  return (
    <>
      {content}
      <ToastHost />
    </>
  );
}
