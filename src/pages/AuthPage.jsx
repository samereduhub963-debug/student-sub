import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useTranslation } from 'react-i18next';
import { ArrowRight, Check, Eye, EyeOff, Sparkles } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { GOOGLE_AUTH_ENABLED } from '@/lib/constants';
import { notify } from '@/lib/notify';
import { toAppError } from '@/lib/errors';
import { Logo } from '@/components/Logo';
import { Button } from '@/components/ui/button';
import { Input, Field } from '@/components/ui/form-fields';
import { Spinner } from '@/components/ui/feedback';
import { ThemeToggle, LanguageToggle } from '@/components/PreferenceToggles';
import { PaletteMenu } from '@/components/PalettePicker';
import { enterDemoMode } from '@/lib/supabase';

const emailSchema = z.string().min(1, 'Email is required').email('Enter a valid email');
const signInSchema = z.object({ email: emailSchema, password: z.string().min(1, 'Password is required') });
const signUpSchema = z
  .object({
    full_name: z.string().trim().min(2, 'Enter your name').max(80),
    email: emailSchema,
    password: z.string().min(8, 'Use at least 8 characters').max(72),
    confirm: z.string(),
  })
  .refine((d) => d.password === d.confirm, { path: ['confirm'], message: 'Passwords do not match' });
const resetSchema = z.object({ email: emailSchema });
const newPasswordSchema = z
  .object({ password: z.string().min(8, 'Use at least 8 characters').max(72), confirm: z.string() })
  .refine((d) => d.password === d.confirm, { path: ['confirm'], message: 'Passwords do not match' });

export default function AuthPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [mode, setMode] = useState(params.get('mode') === 'reset' ? 'reset' : 'signin');
  const [recovery, setRecovery] = useState(params.get('mode') === 'reset');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState('');

  const schema = recovery
    ? newPasswordSchema
    : mode === 'signup'
      ? signUpSchema
      : mode === 'reset'
        ? resetSchema
        : signInSchema;

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm({ resolver: zodResolver(schema), defaultValues: { email: '', password: '', confirm: '', full_name: '' } });

  useEffect(() => {
    reset({ email: '', password: '', confirm: '', full_name: '' });
  }, [mode, recovery, reset]);

  const switchMode = (next) => {
    setInfo('');
    setMode(next);
  };

  useEffect(() => {
    if (!supabase) return undefined;
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') setRecovery(true);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const onSubmit = async (values) => {
    if (!supabase) return;
    setBusy(true);
    setInfo('');
    try {
      if (recovery) {
        const { error } = await supabase.auth.updateUser({ password: values.password });
        if (error) throw error;
        notify.success(t('toasts.resetSent'));
        navigate('/dashboard', { replace: true });
        return;
      }
      if (mode === 'signin') {
        const { data: signInData, error } = await supabase.auth.signInWithPassword({ email: values.email, password: values.password });
        if (error) throw error;
        const signedIn = signInData?.user;
        const name = signedIn?.user_metadata?.full_name || signedIn?.email?.split('@')[0] || '';
        notify.success(t('toasts.welcome', { name }));
        navigate('/dashboard', { replace: true });
        return;
      }
      if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email: values.email,
          password: values.password,
          options: {
            data: { full_name: values.full_name },
            emailRedirectTo: `${window.location.origin}/auth`,
          },
        });
        if (error) throw error;
        if (data.session) {
          notify.success(t('toasts.accountCreated'));
          navigate('/onboarding', { replace: true });
        } else {
          setInfo(t('auth.checkEmail'));
          notify.info(t('auth.checkEmail'));
          setMode('signin');
        }
        return;
      }
      const { error } = await supabase.auth.resetPasswordForEmail(values.email, {
        redirectTo: `${window.location.origin}/auth?mode=reset`,
      });
      if (error) throw error;
      setInfo(t('auth.resetSent'));
      notify.success(t('toasts.resetSent'));
    } catch (error) {
      notify.error(toAppError(error));
    } finally {
      setBusy(false);
    }
  };

  const google = async () => {
    if (!supabase) return;
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${window.location.origin}/dashboard` },
      });
      if (error) throw error;
    } catch (error) {
      notify.error(toAppError(error));
    }
  };

  const tryDemo = () => {
    enterDemoMode();
    navigate('/dashboard');
  };

  const title = recovery ? t('auth.resetTitle') : mode === 'signup' ? t('auth.signUpTitle') : mode === 'reset' ? t('auth.resetTitle') : t('auth.signInTitle');
  const subtitle = recovery ? t('auth.resetSubtitle') : mode === 'signup' ? t('auth.signUpSubtitle') : mode === 'reset' ? t('auth.resetSubtitle') : t('auth.signInSubtitle');

  return (
    <div className="grid min-h-dvh bg-background lg:grid-cols-[1.05fr_0.95fr]">
      <section className="relative hidden flex-col justify-between overflow-hidden bg-primary p-10 text-primary-foreground lg:flex xl:p-14">
        <div className="mono-grid absolute inset-0 opacity-15" aria-hidden="true" />
        <div className="relative flex items-center gap-2.5">
          <span className="grid h-9 w-9 place-items-center rounded-lg border-2 border-current text-sm font-extrabold">M</span>
          <span className="text-base font-bold tracking-tight">MonoStudy AI</span>
        </div>
        <div className="relative max-w-lg">
          <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-current/30 px-3 py-1 text-[11px] font-semibold uppercase tracking-widest">
            <Sparkles className="h-3.5 w-3.5" /> {t('common.tagline')}
          </p>
          <h1 className="text-5xl font-extrabold leading-[1.05] tracking-tight xl:text-6xl">{t('auth.sideTitle')}</h1>
          <p className="mt-4 max-w-md text-[15px] leading-relaxed opacity-75">{t('auth.sideBody')}</p>
        </div>
        <ul className="relative space-y-3 text-sm">
          {[t('auth.feature1'), t('auth.feature2'), t('auth.feature3')].map((f) => (
            <li key={f} className="flex items-center gap-2.5">
              <span className="grid h-5 w-5 place-items-center rounded-full border border-current/40">
                <Check className="h-3 w-3" strokeWidth={2.4} />
              </span>
              {f}
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col">
        <header className="flex h-16 items-center justify-between px-4 sm:px-8">
          <div className="lg:hidden">
            <Logo to="/" />
          </div>
          <div className="ms-auto flex items-center gap-2">
            <PaletteMenu />
            <ThemeToggle />
            <LanguageToggle />
          </div>
        </header>

        <div className="flex flex-1 items-center justify-center px-4 py-8 sm:px-8">
          <div className="w-full max-w-sm">
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{subtitle}</p>

            {info ? <div className="mt-4 rounded-lg border-2 border-foreground px-3.5 py-3 text-sm font-medium">{info}</div> : null}

            {!recovery && mode !== 'reset' && GOOGLE_AUTH_ENABLED ? (
              <>
                <Button variant="outline" size="lg" className="mt-6 w-full" onClick={google} type="button">
                  <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true" fill="currentColor">
                    <path d="M12 11v2.4h6.1c-.3 1.5-1.9 4.4-6.1 4.4-3.7 0-6.7-3-6.7-6.8s3-6.8 6.7-6.8c2.1 0 3.5.9 4.3 1.7l2-1.9C16.9 2.5 14.7 1.6 12 1.6 6.3 1.6 1.7 6.2 1.7 12S6.3 22.4 12 22.4c6.9 0 9.5-6 9.5-9.1 0-.6-.1-1.1-.2-1.5L12 11z" />
                  </svg>
                  {t('auth.google')}
                </Button>
                <div className="my-5 flex items-center gap-3 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  <span className="h-px flex-1 bg-border" />
                  {t('common.or')}
                  <span className="h-px flex-1 bg-border" />
                </div>
              </>
            ) : null}

            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
              {recovery ? (
                <>
                  <Field label={t('auth.password')} htmlFor="password" error={errors.password?.message}>
                    <div className="relative">
                      <Input id="password" type={showPassword ? 'text' : 'password'} autoComplete="new-password" className="pe-10" {...register('password')} />
                      <button type="button" onClick={() => setShowPassword((s) => !s)} className="absolute end-1 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-md text-muted-foreground hover:bg-accent" aria-label={showPassword ? 'Hide password' : 'Show password'}>
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </Field>
                  <Field label={t('auth.confirmPassword')} htmlFor="confirm" error={errors.confirm?.message}>
                    <Input id="confirm" type={showPassword ? 'text' : 'password'} autoComplete="new-password" {...register('confirm')} />
                  </Field>
                  <Button type="submit" size="lg" className="w-full" disabled={busy}>
                    {busy ? <Spinner /> : null}
                    {t('common.save')}
                  </Button>
                </>
              ) : mode === 'signup' ? (
                <>
                  <Field label={t('auth.fullName')} htmlFor="full_name" error={errors.full_name?.message}>
                    <Input id="full_name" autoComplete="name" placeholder="Sara Ahmed" {...register('full_name')} />
                  </Field>
                  <Field label={t('auth.email')} htmlFor="email" error={errors.email?.message}>
                    <Input id="email" type="email" autoComplete="email" placeholder="you@example.com" dir="ltr" {...register('email')} />
                  </Field>
                  <Field label={t('auth.password')} htmlFor="password" error={errors.password?.message} hint={t('auth.passwordHint')}>
                    <Input id="password" type={showPassword ? 'text' : 'password'} autoComplete="new-password" {...register('password')} />
                  </Field>
                  <Field label={t('auth.confirmPassword')} htmlFor="confirm" error={errors.confirm?.message}>
                    <Input id="confirm" type={showPassword ? 'text' : 'password'} autoComplete="new-password" {...register('confirm')} />
                  </Field>
                  <Button type="submit" size="lg" className="w-full" disabled={busy}>
                    {busy ? <Spinner /> : null}
                    {busy ? t('auth.creating') : t('auth.submitSignUp')}
                  </Button>
                </>
              ) : mode === 'reset' ? (
                <>
                  <Field label={t('auth.email')} htmlFor="email" error={errors.email?.message}>
                    <Input id="email" type="email" autoComplete="email" placeholder="you@example.com" dir="ltr" {...register('email')} />
                  </Field>
                  <Button type="submit" size="lg" className="w-full" disabled={busy}>
                    {busy ? <Spinner /> : null}
                    {busy ? t('auth.sending') : t('auth.submitReset')}
                  </Button>
                </>
              ) : (
                <>
                  <Field label={t('auth.email')} htmlFor="email" error={errors.email?.message}>
                    <Input id="email" type="email" autoComplete="email" placeholder="you@example.com" dir="ltr" {...register('email')} />
                  </Field>
                  <Field label={t('auth.password')} htmlFor="password" error={errors.password?.message}>
                    <div className="relative">
                      <Input id="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" className="pe-10" {...register('password')} />
                      <button type="button" onClick={() => setShowPassword((s) => !s)} className="absolute end-1 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-md text-muted-foreground hover:bg-accent" aria-label={showPassword ? 'Hide password' : 'Show password'}>
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </Field>
                  <div className="flex justify-end">
                    <button type="button" onClick={() => switchMode('reset')} className="text-xs font-medium underline-offset-4 hover:underline">
                      {t('auth.forgot')}
                    </button>
                  </div>
                  <Button type="submit" size="lg" className="w-full" disabled={busy}>
                    {busy ? <Spinner /> : null}
                    {busy ? t('auth.signingIn') : t('auth.submitSignIn')}
                  </Button>
                </>
              )}
            </form>

            <div className="mt-6 text-center text-sm">
              {recovery || mode === 'reset' ? (
                <button type="button" onClick={() => { setRecovery(false); switchMode('signin'); }} className="font-semibold underline underline-offset-4">
                  {t('auth.backToSignIn')}
                </button>
              ) : mode === 'signup' ? (
                <p className="text-muted-foreground">
                  {t('auth.haveAccount')}{' '}
                  <button type="button" onClick={() => switchMode('signin')} className="font-semibold text-foreground underline underline-offset-4">
                    {t('auth.signIn')}
                  </button>
                </p>
              ) : (
                <p className="text-muted-foreground">
                  {t('auth.noAccount')}{' '}
                  <button type="button" onClick={() => switchMode('signup')} className="font-semibold text-foreground underline underline-offset-4">
                    {t('auth.signUp')}
                  </button>
                </p>
              )}
            </div>

            <button type="button" onClick={tryDemo} className="mx-auto mt-6 flex items-center gap-1.5 text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
              {t('setup.demoButton')}
              <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
