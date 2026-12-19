import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDispatch } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import { Plus, X, ArrowRight, Target, CalendarDays, Languages, SunMoon, Palette } from 'lucide-react';
import { Logo } from '@/components/Logo';
import { useProfile, useUpdateProfile } from '@/hooks/queries';
import { setLanguage, setTheme, setThemePalette } from '@/store/uiSlice';
import { notify } from '@/lib/notify';
import { Button } from '@/components/ui/button';
import { Input, Field } from '@/components/ui/form-fields';
import { Spinner } from '@/components/ui/feedback';
import { Segmented } from '@/components/Segmented';
import { PalettePicker } from '@/components/PalettePicker';

export default function OnboardingPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { profile, isLoading } = useProfile();
  const updateProfile = useUpdateProfile();

  const [language, setLang] = useState(profile?.language || i18n.language || 'en');
  const [theme, setThemeLocal] = useState(profile?.theme || 'light');
  const [palette, setPaletteLocal] = useState(profile?.theme_palette || 'monochrome');
  const [goal, setGoal] = useState(profile?.daily_goal_minutes || 30);
  const [deadlines, setDeadlines] = useState(profile?.exam_deadlines?.length ? profile.exam_deadlines : []);
  const [busy, setBusy] = useState(false);
  const syncedRef = useRef(false);

  useEffect(() => {
    if (!profile || syncedRef.current) return;
    syncedRef.current = true;
    setLang(profile.language || 'en');
    setThemeLocal(profile.theme || 'light');
    setPaletteLocal(profile.theme_palette || 'monochrome');
    setGoal(profile.daily_goal_minutes || 30);
    setDeadlines(profile.exam_deadlines || []);
  }, [profile]);

  const changeLanguage = (v) => {
    setLang(v);
    dispatch(setLanguage(v));
  };
  const changeTheme = (v) => {
    setThemeLocal(v);
    dispatch(setTheme(v));
  };
  const changePalette = (v) => {
    setPaletteLocal(v);
    dispatch(setThemePalette(v));
  };

  const addDeadline = () => setDeadlines((d) => [...d, { title: '', date: '' }]);
  const patchDeadline = (i, patch) => setDeadlines((d) => d.map((item, idx) => (idx === i ? { ...item, ...patch } : item)));
  const removeDeadline = (i) => setDeadlines((d) => d.filter((_, idx) => idx !== i));

  const finish = async () => {
    setBusy(true);
    try {
      const cleanDeadlines = deadlines.filter((d) => d.title.trim() && d.date);
      await updateProfile.mutateAsync({
        language,
        theme,
        theme_palette: palette,
        color_mode: theme,
        daily_goal_minutes: Math.min(240, Math.max(10, Number(goal) || 30)),
        exam_deadlines: cleanDeadlines,
        onboarding_complete: true,
      });
      notify.success(t('toasts.onboardingDone'));
      navigate('/dashboard', { replace: true });
    } catch {
      /* toast handled in hook */
    } finally {
      setBusy(false);
    }
  };

  if (isLoading && !profile) {
    return (
      <div className="grid min-h-dvh place-items-center bg-background">
        <Spinner className="h-6 w-6" />
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="mx-auto flex h-16 w-full max-w-3xl items-center justify-between px-4">
        <Logo />
        <span className="text-xs font-medium text-muted-foreground">1 / 1</span>
      </header>
      <main className="mx-auto flex w-full max-w-3xl flex-1 items-start justify-center px-4 pb-12 pt-4 sm:items-center sm:pt-0">
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, ease: 'easeOut' }} className="w-full">
          <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">{t('onboarding.title')}</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{t('onboarding.subtitle')}</p>

          <div className="mt-7 space-y-5">
            <section className="card-mono p-5">
              <div className="mb-3 flex items-center gap-2">
                <Languages className="h-4 w-4" strokeWidth={1.9} />
                <h2 className="text-sm font-semibold">{t('onboarding.language')}</h2>
              </div>
              <Segmented
                value={language}
                onChange={changeLanguage}
                options={[
                  { value: 'en', label: 'English' },
                  { value: 'ar', label: 'العربية' },
                ]}
                ariaLabel={t('onboarding.language')}
              />
            </section>

            <section className="card-mono p-5">
              <div className="mb-3 flex items-center gap-2">
                <SunMoon className="h-4 w-4" strokeWidth={1.9} />
                <h2 className="text-sm font-semibold">{t('onboarding.theme')}</h2>
              </div>
              <Segmented
                value={theme}
                onChange={changeTheme}
                options={[
                  { value: 'light', label: t('common.light') },
                  { value: 'dark', label: t('common.dark') },
                ]}
                ariaLabel={t('onboarding.theme')}
              />
            </section>

            <section className="card-mono p-5">
              <div className="mb-1 flex items-center gap-2">
                <Palette className="h-4 w-4" strokeWidth={1.9} />
                <h2 className="text-sm font-semibold">{t('settings.palette')}</h2>
              </div>
              <p className="mb-3 text-xs leading-relaxed text-muted-foreground">{t('settings.paletteHint')}</p>
              <PalettePicker value={palette} onChange={changePalette} mode={theme} />
            </section>

            <section className="card-mono p-5">
              <div className="mb-3 flex items-center gap-2">
                <Target className="h-4 w-4" strokeWidth={1.9} />
                <h2 className="text-sm font-semibold">{t('onboarding.goal')}</h2>
              </div>
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                <input
                  type="range"
                  min="10"
                  max="180"
                  step="5"
                  value={goal}
                  onChange={(e) => setGoal(Number(e.target.value))}
                  className="h-2 w-full flex-1 cursor-pointer appearance-none rounded-full bg-muted accent-foreground"
                  aria-label={t('onboarding.goal')}
                />
                <span className="min-w-[110px] text-center text-sm font-bold tabular-nums sm:text-end">{t('onboarding.goalLabel', { n: goal })}</span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{t('onboarding.goalHint')}</p>
            </section>

            <section className="card-mono p-5">
              <div className="mb-1 flex items-center gap-2">
                <CalendarDays className="h-4 w-4" strokeWidth={1.9} />
                <h2 className="text-sm font-semibold">{t('onboarding.deadlines')}</h2>
                <span className="text-xs text-muted-foreground">{t('common.optionalParen')}</span>
              </div>
              <p className="mb-3 text-xs leading-relaxed text-muted-foreground">{t('onboarding.deadlinesHint')}</p>
              <div className="space-y-2.5">
                {deadlines.map((d, i) => (
                  <div key={i} className="flex flex-col gap-2 sm:flex-row sm:items-end">
                    <Field className="flex-1" label={t('onboarding.deadlineTitle')}>
                      <Input value={d.title} onChange={(e) => patchDeadline(i, { title: e.target.value })} placeholder={t('subjects.titlePlaceholder')} />
                    </Field>
                    <Field className="sm:w-44" label={t('onboarding.deadlineDate')}>
                      <Input type="date" value={d.date} onChange={(e) => patchDeadline(i, { date: e.target.value })} dir="ltr" />
                    </Field>
                    <Button variant="ghost" size="icon" onClick={() => removeDeadline(i)} aria-label={t('common.remove')} className="shrink-0">
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>
              <Button variant="outline" size="sm" className="mt-3" onClick={addDeadline}>
                <Plus className="h-3.5 w-3.5" />
                {t('onboarding.addDeadline')}
              </Button>
            </section>
          </div>

          <Button size="lg" className="mt-6 w-full" onClick={finish} disabled={busy}>
            {busy ? <Spinner /> : null}
            {busy ? t('onboarding.finishing') : t('onboarding.finish')}
            {!busy ? <ArrowRight className="h-4 w-4 rtl:rotate-180" /> : null}
          </Button>
        </motion.div>
      </main>
    </div>
  );
}
