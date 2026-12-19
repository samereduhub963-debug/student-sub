import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Database, KeyRound, TerminalSquare, ArrowRight, BookOpenText, Check } from 'lucide-react';
import { Logo } from '@/components/Logo';
import { Button } from '@/components/ui/button';
import { ThemeToggle, LanguageToggle } from '@/components/PreferenceToggles';
import { PaletteMenu } from '@/components/PalettePicker';
import { enterDemoMode } from '@/lib/supabase';

export default function SetupNotice() {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const startDemo = () => {
    enterDemoMode();
    navigate('/dashboard');
  };

  return (
    <div className="min-h-dvh bg-background">
      <header className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-4 sm:px-6">
        <Logo to="/" />
        <div className="flex items-center gap-2">
          <PaletteMenu />
          <ThemeToggle />
          <LanguageToggle />
        </div>
      </header>
      <main className="mx-auto grid w-full max-w-6xl gap-8 px-4 pb-16 pt-6 sm:px-6 lg:grid-cols-[1.15fr_0.85fr] lg:gap-12 lg:pt-12">
        <section>
          <span className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold uppercase tracking-wider">
            <span className="h-1.5 w-1.5 rounded-full bg-foreground" />
            {t('setup.badge')}
          </span>
          <h1 className="mt-4 max-w-xl text-3xl font-extrabold leading-[1.1] tracking-tight sm:text-4xl">{t('setup.title')}</h1>
          <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-muted-foreground">{t('setup.subtitle')}</p>

          <ol className="mt-8 space-y-3">
            {[
              { icon: KeyRound, title: t('setup.step1Title'), body: t('setup.step1Body'), code: 'cp .env.example .env' },
              { icon: Database, title: t('setup.step2Title'), body: t('setup.step2Body'), code: 'VITE_SUPABASE_URL=...\nVITE_SUPABASE_ANON_KEY=...' },
              { icon: TerminalSquare, title: t('setup.step3Title'), body: t('setup.step3Body'), code: 'supabase functions deploy ai-gateway' },
            ].map((step, i) => (
              <li key={step.title} className="card-mono flex gap-4 p-4 sm:p-5">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
                  <step.icon className="h-4 w-4" strokeWidth={1.9} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <span className="font-mono text-[11px] text-muted-foreground">0{i + 1}</span>
                    <h2 className="text-sm font-semibold">{step.title}</h2>
                  </div>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{step.body}</p>
                  <pre className="mt-2.5 overflow-x-auto rounded-md border bg-muted/60 px-3 py-2 font-mono text-[11px] leading-5 text-foreground" dir="ltr">{step.code}</pre>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <aside className="flex flex-col gap-4 lg:pt-12">
          <div className="card-mono relative overflow-hidden p-6">
            <div className="mono-grid pointer-events-none absolute inset-0 opacity-60" aria-hidden="true" />
            <div className="relative">
              <div className="mb-5 inline-flex items-center gap-2 rounded-full border bg-background px-3 py-1 text-[11px] font-semibold">
                <span className="h-1.5 w-1.5 rounded-full bg-foreground" />
                {t('common.demoMode')}
              </div>
              <h2 className="text-2xl font-bold leading-tight tracking-tight">{t('setup.demoButton')}</h2>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{t('setup.demoNote')}</p>
              <ul className="mt-4 space-y-2 text-sm">
                {[t('auth.feature1'), t('auth.feature2'), t('auth.feature3')].map((f) => (
                  <li key={f} className="flex items-start gap-2">
                    <Check className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
              <Button size="lg" className="mt-6 w-full" onClick={startDemo}>
                {t('setup.demoButton')}
                <ArrowRight className="h-4 w-4 rtl:rotate-180" />
              </Button>
            </div>
          </div>

          <div className="card-mono p-5">
            <div className="flex items-start gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border">
                <BookOpenText className="h-4 w-4" strokeWidth={1.8} />
              </span>
              <div>
                <h3 className="text-sm font-semibold">{t('setup.guide')}</h3>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{t('setup.guideHint')}</p>
                <a
                  href="/SETUP_GUIDE.txt"
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2 inline-flex items-center gap-1 text-xs font-semibold underline underline-offset-4"
                >
                  {t('common.open')} SETUP_GUIDE.txt
                </a>
              </div>
            </div>
          </div>
        </aside>
      </main>
    </div>
  );
}
