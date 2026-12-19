import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ChartNoAxesColumn, Sparkles, Loader2, Target, TrendingUp, Clock3, AlertTriangle, CheckCircle2, CalendarClock,
  ListOrdered, Lightbulb, XCircle, Trophy, ArrowRight, RotateCcw, Brain,
} from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { StatCard } from '@/components/StatCard';
import { EmptyState } from '@/components/EmptyState';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { Markdown } from '@/components/Markdown';
import { Button } from '@/components/ui/button';
import { Badge, Skeleton } from '@/components/ui/feedback';
import { Progress } from '@/components/ui/radix';
import { useAnalytics, useProfile } from '@/hooks/queries';
import { useCooldown } from '@/hooks/useCooldown';
import { runAi } from '@/services/ai';
import { notify } from '@/lib/notify';
import { AppError } from '@/lib/errors';
import { localGet, localSet, formatDate, formatMinutes, formatNumber, formatPercent, todayISO, addDays, cn } from '@/lib/utils';

const ScoreTrendChart = lazy(() => import('@/components/charts/Charts').then((m) => ({ default: m.ScoreTrendChart })));
const AccuracyBarChart = lazy(() => import('@/components/charts/Charts').then((m) => ({ default: m.AccuracyBarChart })));

function calcQuizStreak(trend = []) {
  const days = new Set(trend.map((t) => todayISO(new Date(t.date))));
  let cursor = new Date();
  if (!days.has(todayISO(cursor))) cursor = addDays(cursor, -1);
  let streak = 0;
  while (days.has(todayISO(cursor))) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

export default function AnalyticsPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const navigate = useNavigate();
  const { data: analytics, isLoading } = useAnalytics();
  const { profile } = useProfile();
  const [cooling, startCooldown] = useCooldown(4000);
  const [diagnosis, setDiagnosis] = useState(() => localGet('monostudy:diagnosis', null));
  const [analyzing, setAnalyzing] = useState(false);
  const abortRef = useRef(null);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  const totals = analytics?.totals || {};
  const subjects = analytics?.subjects || [];
  const trend = analytics?.trend || [];
  const weakTopics = analytics?.weak_topics || [];
  const mastered = analytics?.mastered_topics || [];
  const streak = useMemo(() => calcQuizStreak(trend), [trend]);
  const hasData = Number(totals.quizzes) > 0 || Number(totals.study_minutes) > 0;
  const deadlines = (profile?.exam_deadlines || []).filter((d) => d?.date).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));

  const analyze = async () => {
    if (analyzing || cooling || !analytics) return;
    setAnalyzing(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      const res = await runAi(
        'analyze_performance',
        { metrics: analytics, exam_deadlines: profile?.exam_deadlines || [], subject_title: '' },
        { signal: ctrl.signal, language: lang },
      );
      if (res.fallbackTriggered) notify.fallback(res.modelUsed);
      const d = res.data || {};
      if (typeof d.readiness !== 'number' || !Array.isArray(d.weakestConcepts)) throw new AppError('invalidJson');
      const normalized = {
        readiness: Math.max(0, Math.min(100, Math.round(d.readiness))),
        summary: String(d.summary || ''),
        weakestConcepts: d.weakestConcepts || [],
        focusOrder: Array.isArray(d.focusOrder) ? d.focusOrder : [],
        paceWarning: String(d.paceWarning || ''),
        studyTip: String(d.studyTip || ''),
        generatedAt: new Date().toISOString(),
        basedOn: { attempts: Number(totals.quizzes) || 0, mistakes: Number(totals.mistakes_open || 0) + Number(totals.mistakes_resolved || 0) },
      };
      setDiagnosis(normalized);
      localSet('monostudy:diagnosis', normalized);
      notify.success(t('analytics.generated'));
      startCooldown();
    } catch (error) {
      if (error?.code !== 'cancelled') {
        notify.error(error);
        startCooldown();
      }
    } finally {
      setAnalyzing(false);
    }
  };

  if (isLoading) {
    return (
      <div>
        <PageHeader title={t('analytics.title')} subtitle={t('analytics.subtitle')} />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24 w-full rounded-xl" />)}</div>
        <div className="mt-5 grid gap-4 lg:grid-cols-2"><Skeleton className="h-72 w-full rounded-xl" /><Skeleton className="h-72 w-full rounded-xl" /></div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title={t('analytics.title')}
        subtitle={t('analytics.subtitle')}
        actions={
          <Button onClick={analyze} disabled={analyzing || cooling || !analytics}>
            {analyzing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {analyzing ? t('analytics.analyzing') : t('analytics.analyze')}
          </Button>
        }
      />

      {deadlines.length ? (
        <div className="mb-5 flex flex-wrap gap-2">
          {deadlines.map((d, i) => {
            const days = Math.ceil((new Date(`${d.date}T00:00:00`) - new Date()) / 86400000);
            return (
              <div key={`${d.title}-${i}`} className="inline-flex items-center gap-2 rounded-full border bg-background px-3 py-1.5 text-xs font-medium">
                <CalendarClock className="h-3.5 w-3.5" />
                <span>{d.title}</span>
                <span className="text-muted-foreground">·</span>
                <span className="font-semibold tabular-nums">
                  {days < 0 ? t('analytics.examPast', { title: d.title }).split(' ').slice(-2).join(' ') || '—' : days === 0 ? t('analytics.examToday', { title: d.title }) : t('analytics.examIn', { n: formatNumber(days, lang), title: d.title })}
                </span>
              </div>
            );
          })}
        </div>
      ) : null}

      {!hasData ? (
        <EmptyState
          icon={ChartNoAxesColumn}
          title={t('analytics.noData')}
          description={t('analytics.noDataHint')}
          action={<Button onClick={() => navigate('/quizzes?new=1')}><Sparkles className="h-4 w-4" />{t('quizzes.newQuiz')}</Button>}
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard icon={Trophy} label={t('analytics.totalQuizzes')} value={formatNumber(totals.quizzes || 0, lang)} />
            <StatCard icon={Target} label={t('analytics.avgScore')} value={formatPercent(totals.average_score || 0, lang)} />
            <StatCard icon={Clock3} label={t('analytics.focusMinutes')} value={formatMinutes(totals.study_minutes || 0, lang)} hint={t('analytics.studyHours')} />
            <StatCard icon={TrendingUp} label={t('analytics.quizStreak')} value={`${formatNumber(streak, lang)} ${t('common.days')}`} />
          </div>

          <div className="mt-5 grid gap-5 lg:grid-cols-2">
            <section className="card-mono p-5">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">{t('analytics.scoreTrend')}</h2>
                <Badge variant="outline">{t('analytics.trend')}</Badge>
              </div>
              {trend.length ? (
                <ErrorBoundary label={t('analytics.scoreTrend')}>
                  <Suspense fallback={<Skeleton className="h-64 w-full" />}>
                    <ScoreTrendChart data={trend} lang={lang} />
                  </Suspense>
                </ErrorBoundary>
              ) : (
                <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">{t('analytics.noDataHint')}</p>
              )}
            </section>

            <section className="card-mono p-5">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">{t('analytics.accuracyBySubject')}</h2>
                <Badge variant="outline">{t('analytics.accuracy')}</Badge>
              </div>
              {subjects.length ? (
                <ErrorBoundary label={t('analytics.accuracyBySubject')}>
                  <Suspense fallback={<Skeleton className="h-64 w-full" />}>
                    <AccuracyBarChart data={subjects} lang={lang} />
                  </Suspense>
                </ErrorBoundary>
              ) : (
                <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">{t('analytics.noSubjectData')}</p>
              )}
            </section>
          </div>

          <section className="card-mono mt-5 p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground"><Brain className="h-4 w-4" strokeWidth={1.9} /></span>
                <div>
                  <h2 className="text-sm font-semibold">{t('analytics.diagnosis')}</h2>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{t('analytics.diagnosisHint')}</p>
                </div>
              </div>
              {diagnosis?.generatedAt ? (
                <Badge variant="secondary" className="w-fit shrink-0">{formatDate(diagnosis.generatedAt, lang)}</Badge>
              ) : null}
            </div>

            {diagnosis ? (
              <div className="mt-5 grid gap-5 lg:grid-cols-[220px_minmax(0,1fr)]">
                <div className="rounded-xl border-2 border-foreground p-5 text-center">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{t('analytics.estimatedReadiness')}</p>
                  <p className="mt-2 text-5xl font-extrabold tracking-tighter tabular-nums">{formatPercent(diagnosis.readiness, lang)}</p>
                  <Progress value={diagnosis.readiness} className="mt-3 h-2" />
                  <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
                    {diagnosis.basedOn ? t('analytics.basedOn', { n: formatNumber(diagnosis.basedOn.attempts, lang), m: formatNumber(diagnosis.basedOn.mistakes, lang) }) : ''}
                  </p>
                </div>

                <div className="space-y-4">
                  {diagnosis.summary ? <Markdown content={diagnosis.summary} /> : null}

                  {diagnosis.paceWarning ? (
                    <div className="flex items-start gap-2.5 rounded-lg border-2 border-foreground p-3.5">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      <div>
                        <p className="text-xs font-bold uppercase tracking-wide">{t('analytics.paceWarning')}</p>
                        <p className="mt-1 text-sm leading-relaxed">{diagnosis.paceWarning}</p>
                      </div>
                    </div>
                  ) : null}

                  {diagnosis.weakestConcepts?.length ? (
                    <div>
                      <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{t('analytics.weakest')}</h3>
                      <ul className="space-y-2">
                        {diagnosis.weakestConcepts.map((c, i) => (
                          <li key={i} className="flex items-start gap-2.5 rounded-lg border p-3">
                            <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border text-[10px] font-bold">{i + 1}</span>
                            <div className="min-w-0">
                              <p className="text-sm font-semibold">{c.topic}</p>
                              {c.reason ? <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{c.reason}</p> : null}
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {diagnosis.focusOrder?.length ? (
                    <div>
                      <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground"><ListOrdered className="h-3.5 w-3.5" />{t('analytics.focusOrder')}</h3>
                      <ol className="space-y-1.5">
                        {diagnosis.focusOrder.map((f, i) => (
                          <li key={i} className="flex flex-wrap items-baseline gap-x-2 rounded-lg bg-muted/50 px-3 py-2 text-sm">
                            <span className="font-bold tabular-nums">{formatNumber(f.order || i + 1, lang)}.</span>
                            <span className="min-w-0 flex-1 font-medium">{f.topic}</span>
                            {f.minutes ? <Badge variant="outline">{t('common.min')} {formatNumber(f.minutes, lang)}</Badge> : null}
                            {f.reason ? <span className="w-full text-xs leading-relaxed text-muted-foreground">{f.reason}</span> : null}
                          </li>
                        ))}
                      </ol>
                    </div>
                  ) : null}

                  {diagnosis.studyTip ? (
                    <div className="flex items-start gap-2.5 rounded-lg border bg-muted/40 p-3.5">
                      <Lightbulb className="mt-0.5 h-4 w-4 shrink-0" />
                      <p className="text-sm leading-relaxed">{diagnosis.studyTip}</p>
                    </div>
                  ) : null}

                  <Button variant="outline" size="sm" onClick={analyze} disabled={analyzing || cooling}>
                    {analyzing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                    {analyzing ? t('analytics.analyzing') : t('analytics.analyze')}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="mt-5 flex flex-col items-center rounded-xl border border-dashed p-7 text-center">
                <Sparkles className="mb-2 h-5 w-5 text-muted-foreground" strokeWidth={1.7} />
                <p className="max-w-md text-sm leading-relaxed text-muted-foreground">{t('analytics.noDiagnosis')}</p>
                <Button className="mt-4" onClick={analyze} disabled={analyzing || cooling}>
                  {analyzing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                  {analyzing ? t('analytics.analyzing') : t('analytics.analyze')}
                </Button>
              </div>
            )}
          </section>

          <div className="mt-5 grid gap-5 lg:grid-cols-2">
            <section className="card-mono p-5">
              <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold"><XCircle className="h-4 w-4" strokeWidth={1.9} />{t('analytics.weakTopics')}</h2>
              {weakTopics.length ? (
                <ul className="space-y-2">
                  {weakTopics.map((w, i) => (
                    <li key={i} className="flex items-start justify-between gap-3 rounded-lg border p-3">
                      <span className="line-clamp-2 text-sm" dir="auto">{w.topic}</span>
                      <Badge variant="strong" className="shrink-0">×{formatNumber(w.wrong_count, lang)}</Badge>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="rounded-lg border border-dashed p-4 text-sm leading-relaxed text-muted-foreground">{t('analytics.noWeakTopics')}</p>
              )}
            </section>

            <section className="card-mono p-5">
              <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold"><CheckCircle2 className="h-4 w-4" strokeWidth={1.9} />{t('analytics.masteredTopics')}</h2>
              {mastered.length ? (
                <ul className="space-y-2">
                  {mastered.map((m, i) => (
                    <li key={i} className="flex items-start gap-2.5 rounded-lg border p-3">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
                      <span className="line-clamp-2 text-sm" dir="auto">{m.topic}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="rounded-lg border border-dashed p-4 text-sm leading-relaxed text-muted-foreground">{t('analytics.noMastered')}</p>
              )}
            </section>
          </div>

          <p className="mt-5 text-center text-[11px] text-muted-foreground">{t('analytics.basedOn', { n: formatNumber(totals.quizzes || 0, lang), m: formatNumber((totals.mistakes_open || 0) + (totals.mistakes_resolved || 0), lang) })}</p>
        </>
      )}
    </div>
  );
}
