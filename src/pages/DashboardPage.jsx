import { useMemo, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import {
  Flame, Target, Trophy, ListChecks, CalendarDays, Sparkles, ArrowRight, Plus, FilePlus2, Upload, TriangleAlert,
  Clock3, CheckCircle2, Circle, PlayCircle, Timer as TimerIcon, BookOpen,
} from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { StatCard } from '@/components/StatCard';
import { SubjectIcon } from '@/components/SubjectIcon';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/radix';
import { Skeleton, Badge } from '@/components/ui/feedback';
import { EmptyState } from '@/components/EmptyState';
import { useGsapReveal } from '@/hooks/useGsapReveal';
import { useProfile, useSubjects, useDailyQuests, useSchedule, useMistakes, useStudyLogs } from '@/hooks/queries';
import { selectQuiz } from '@/store/quizSlice';
import { formatMinutes, formatNumber, formatPercent, todayISO, cn } from '@/lib/utils';
import { levelProgress } from '@/lib/gamification';

export default function DashboardPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const navigate = useNavigate();
  const rootRef = useRef(null);
  const activeQuiz = useSelector(selectQuiz);

  const { profile, isLoading: profileLoading } = useProfile();
  const { data: subjects = [], isLoading: subjectsLoading } = useSubjects();
  const { data: quests = [], isLoading: questsLoading } = useDailyQuests();
  const { data: schedule } = useSchedule();
  const { data: mistakes = [] } = useMistakes({ unresolvedOnly: true, limit: 20 });
  const { data: logs = [] } = useStudyLogs();

  const today = todayISO();
  const todayLogs = useMemo(() => logs.filter((l) => l.kind === 'focus' && todayISO(new Date(l.created_at)) === today), [logs, today]);
  const focusMinutes = todayLogs.reduce((s, l) => s + (Number(l.minutes) || 0), 0);
  const goal = Number(profile?.daily_goal_minutes) || 30;
  const goalPct = Math.min(100, Math.round((focusMinutes / goal) * 100));
  const xp = levelProgress(profile?.xp || 0);
  const hour = new Date().getHours();
  const greeting = hour < 12 ? t('dashboard.greetingMorning') : hour < 18 ? t('dashboard.greetingAfternoon') : t('dashboard.greetingEvening');
  const firstName = (profile?.full_name || '').trim().split(/\s+/)[0] || '';
  const activeSubjects = useMemo(() => subjects.filter((s) => !s.archived), [subjects]);
  const todayBlocks = useMemo(() => {
    const day = schedule?.schedule?.days?.find((d) => d.date === today);
    return (day?.blocks || []).filter((b) => b.type !== 'break');
  }, [schedule, today]);

  const weak = useMemo(() => {
    const map = new Map();
    mistakes.forEach((m) => {
      const title = m.subject_title || t('common.subjects');
      const q = (m.question?.question || '').trim();
      const key = `${title}::${q}`;
      const prev = map.get(key);
      map.set(key, { key, subject: title, question: q, count: (prev?.count || 0) + (Number(m.wrong_count) || 1) });
    });
    return [...map.values()].sort((a, b) => b.count - a.count).slice(0, 3);
  }, [mistakes, t]);

  const questsDone = quests.filter((q) => q.completed).length;
  const dateLabel = useMemo(() => {
    try {
      return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-US', { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date());
    } catch {
      return '';
    }
  }, [lang]);

  useGsapReveal(rootRef, [profile?.id, subjects.length, quests.length]);

  const newNote = () => {
    if (activeSubjects.length) navigate(`/subjects/${activeSubjects[0].id}?tab=notes&new=1`);
    else navigate('/subjects?new=1');
  };

  return (
    <div ref={rootRef}>
      <PageHeader title={`${greeting}${firstName ? `, ${firstName}` : ''}.`} subtitle={dateLabel ? `${dateLabel} · ${t('dashboard.subtitle')}` : t('dashboard.subtitle')} />

      {activeQuiz.status === 'active' && activeQuiz.questions?.length > 0 ? (
        <div data-reveal className="mb-5 flex flex-col gap-3 rounded-xl border-2 border-foreground p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <PlayCircle className="mt-0.5 h-5 w-5 shrink-0" strokeWidth={1.8} />
            <div>
              <p className="text-sm font-semibold">{t('dashboard.resumeQuiz')}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                {activeQuiz.title} · {t('dashboard.resumeQuizHint')}
              </p>
            </div>
          </div>
          <Button size="sm" onClick={() => navigate('/quizzes')}>
            {t('common.continue')}
            <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" />
          </Button>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div data-reveal className="card-mono p-5 sm:col-span-2">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{t('dashboard.level')} {xp.level}</p>
              <p className="mt-1 text-2xl font-extrabold tracking-tight">{t(`levels.${xp.level}`)}</p>
            </div>
            <span className="rounded-full border px-2.5 py-1 text-xs font-bold tabular-nums">
              {formatNumber(profile?.xp || 0, lang)} {t('common.xp')}
            </span>
          </div>
          <Progress value={xp.percent} className="mt-4 h-2" />
          <p className="mt-2 text-xs text-muted-foreground">
            {xp.isMax ? t('dashboard.maxLevel') : t('dashboard.xpProgress', { current: formatNumber(xp.current, lang), next: formatNumber(xp.next, lang), level: xp.level + 1 })}
          </p>
        </div>

        <StatCard data-reveal icon={Flame} label={t('dashboard.streak')} value={formatNumber(profile?.streak || 0, lang)} hint={`${t('dashboard.longest')}: ${formatNumber(profile?.longest_streak || 0, lang)} ${t('common.days')}`} />
        <StatCard data-reveal icon={Target} label={t('dashboard.todayProgress')} value={formatMinutes(focusMinutes, lang)} hint={goalPct >= 100 ? t('dashboard.goalReached') : t('dashboard.goalRemaining', { n: Math.max(0, goal - focusMinutes) })} />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <section data-reveal className="card-mono p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-semibold">
                <ListChecks className="h-4 w-4" strokeWidth={1.9} />
                {t('dashboard.dailyQuests')}
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">{t('dashboard.questsHint')}</p>
            </div>
            <Badge variant="outline" className="shrink-0 tabular-nums">{formatNumber(questsDone, lang)} / 3</Badge>
          </div>
          {questsLoading ? (
            <div className="space-y-3">
              {[0, 1, 2].map((i) => <Skeleton key={i} className="h-14 w-full" />)}
            </div>
          ) : (
            <ul className="space-y-2.5">
              {quests.map((q) => (
                <li key={q.quest_key || q.key} className={cn('flex items-start gap-3 rounded-lg border p-3', q.completed && 'bg-muted/50')}>
                  {q.completed ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} /> : <Circle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" strokeWidth={1.8} />}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                      <p className={cn('text-sm font-medium', q.completed && 'text-muted-foreground line-through decoration-1')}>{t(q.titleKey || `quests.${q.quest_key}_title`)}</p>
                      <span className="text-[11px] font-semibold text-muted-foreground">{t('dashboard.questXp', { xp: q.xp })}</span>
                    </div>
                    <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{t(q.descKey || `quests.${q.quest_key}_desc`)}</p>
                    {!q.completed && q.target > 1 ? (
                      <div className="mt-2 flex items-center gap-2">
                        <Progress value={(Number(q.value) / Number(q.target)) * 100} className="h-1.5 flex-1" />
                        <span className="font-mono text-[10px] tabular-nums text-muted-foreground">{formatNumber(q.value, lang)}/{formatNumber(q.target, lang)}</span>
                      </div>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section data-reveal className="card-mono flex flex-col p-5">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Sparkles className="h-4 w-4" strokeWidth={1.9} />
            {t('dashboard.quickActions')}
          </h2>
          <div className="mt-4 flex flex-1 flex-col gap-2.5">
            <Button className="w-full justify-start" onClick={() => navigate('/quizzes?new=1')}>
              <Upload className="h-4 w-4" />
              {t('dashboard.uploadQuiz')}
            </Button>
            <Button variant="outline" className="w-full justify-start" onClick={() => navigate('/subjects?new=1')}>
              <Plus className="h-4 w-4" />
              {t('dashboard.newSubject')}
            </Button>
            <Button variant="outline" className="w-full justify-start" onClick={newNote}>
              <FilePlus2 className="h-4 w-4" />
              {t('dashboard.newNote')}
            </Button>
            <Button variant="ghost" className="mt-auto w-full justify-start" onClick={() => navigate('/schedule')}>
              <TimerIcon className="h-4 w-4" />
              {t('dashboard.focusNow')}
            </Button>
          </div>
        </section>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <section data-reveal className="card-mono p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <CalendarDays className="h-4 w-4" strokeWidth={1.9} />
              {t('dashboard.todaySchedule')}
            </h2>
            <Button variant="ghost" size="sm" asChild>
              <Link to="/schedule">{t('common.viewAll')}<ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" /></Link>
            </Button>
          </div>
          {todayBlocks.length ? (
            <ul className="space-y-2.5">
              {todayBlocks.map((b) => (
                <li key={b.id} className="flex items-center gap-3 rounded-lg border p-3">
                  <span className="flex w-[74px] shrink-0 flex-col text-xs font-semibold tabular-nums" dir="ltr">
                    <span>{b.start}</span>
                    <span className="font-normal text-muted-foreground">{b.end}</span>
                  </span>
                  <span className="h-8 w-px bg-border" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{b.subjectTitle}</p>
                    <p className="truncate text-xs text-muted-foreground">{b.topic} · {t('schedule.minutes', { n: b.minutes })}</p>
                  </div>
                  {b.done ? <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={2} /> : <Badge variant="secondary" className="shrink-0">{t('schedule.upcoming')}</Badge>}
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState compact icon={CalendarDays} title={t('dashboard.noSchedule')} description={t('schedule.emptyHint')} action={<Button size="sm" variant="outline" onClick={() => navigate('/schedule')}>{t('dashboard.planSchedule')}</Button>} />
          )}
        </section>

        <section data-reveal className="card-mono flex flex-col p-5">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <TriangleAlert className="h-4 w-4" strokeWidth={1.9} />
            {t('dashboard.weakArea')}
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">{t('dashboard.weakAreaHint')}</p>
          {weak.length ? (
            <ul className="mt-4 space-y-2.5">
              {weak.map((w) => (
                <li key={w.key} className="rounded-lg border p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{w.subject}</span>
                    <Badge variant="outline">×{formatNumber(w.count, lang)}</Badge>
                  </div>
                  <p className="mt-1 line-clamp-2 text-sm font-medium" dir="auto">{w.question}</p>
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-4 flex flex-1 flex-col items-center justify-center rounded-lg border border-dashed p-5 text-center">
              <Target className="mb-2 h-5 w-5 text-muted-foreground" strokeWidth={1.7} />
              <p className="text-xs leading-relaxed text-muted-foreground">{t('dashboard.noWeakArea')}</p>
            </div>
          )}
          <div className="mt-4 flex items-center gap-2">
            <Button variant="outline" size="sm" className="flex-1" asChild>
              <Link to="/analytics">{t('dashboard.viewAnalytics')}</Link>
            </Button>
            {mistakes.length ? (
              <Button size="sm" className="flex-1" onClick={() => navigate('/quizzes?source=mistakes')}>
                {t('dashboard.reviewNow')}
              </Button>
            ) : null}
          </div>
        </section>
      </div>

      <section className="mt-8">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold">{t('dashboard.continueStudying')}</h2>
          <Button variant="ghost" size="sm" asChild>
            <Link to="/subjects">{t('common.viewAll')}<ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" /></Link>
          </Button>
        </div>
        {subjectsLoading || profileLoading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => <Skeleton key={i} className="h-32 w-full" />)}
          </div>
        ) : activeSubjects.length ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {activeSubjects.slice(0, 6).map((s) => (
              <Link key={s.id} to={`/subjects/${s.id}`} data-reveal className="card-mono group p-5 transition-colors hover:bg-muted/40">
                <div className="flex items-start justify-between gap-3">
                  <span className="grid h-10 w-10 place-items-center rounded-lg border bg-background">
                    <SubjectIcon name={s.icon} className="h-[18px] w-[18px]" />
                  </span>
                  <ArrowRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5" />
                </div>
                <h3 className="mt-3 truncate text-sm font-semibold">{s.title}</h3>
                <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">{s.description || t('subjects.noExamDate')}</p>
                <div className="mt-3 flex items-center gap-2">
                  <Progress value={s.progress || 0} className="h-1.5 flex-1" />
                  <span className="text-[11px] font-semibold tabular-nums text-muted-foreground">{formatPercent(s.progress || 0, lang)}</span>
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <EmptyState icon={BookOpen} title={t('dashboard.noSubjects')} description={t('dashboard.noSubjectsHint')} action={<Button onClick={() => navigate('/subjects?new=1')}><Plus className="h-4 w-4" />{t('dashboard.createFirst')}</Button>} />
        )}
      </section>
    </div>
  );
}
