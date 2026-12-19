import { useEffect, useMemo, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import {
  CalendarDays, Sparkles, Loader2, Timer as TimerIcon, Play, Pause, RotateCcw, SkipForward, Check, CheckCircle2,
  Circle, Coffee, Clock3, AlertTriangle, Shuffle, Lightbulb, RefreshCw, ChevronRight, BookOpen, X,
} from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { EmptyState } from '@/components/EmptyState';
import { Button } from '@/components/ui/button';
import { Badge, Skeleton } from '@/components/ui/feedback';
import { Progress, Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/radix';
import { Segmented } from '@/components/Segmented';
import { useSubjects, useSchedule, useSaveSchedule, useCompleteScheduleSession, useAnalytics } from '@/hooks/queries';
import { useCooldown } from '@/hooks/useCooldown';
import { selectTimer, startTimer, pauseTimer, resumeTimer, resetTimer, setTimerMode, setDurations, setTimerSubject, skipTimer } from '@/store/timerSlice';
import { runAi } from '@/services/ai';
import { WEEK_DAYS } from '@/lib/constants';
import { notify } from '@/lib/notify';
import { AppError } from '@/lib/errors';
import { addDays, cn, formatClock, formatDate, formatMinutes, formatNumber, startOfWeek, todayISO } from '@/lib/utils';

const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const ALL_DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

function parseTime(t) {
  const [h, m] = String(t || '16:00').split(':').map(Number);
  return (Number.isFinite(h) ? h : 16) * 60 + (Number.isFinite(m) ? m : 0);
}
function fmtTime(mins) {
  const m = ((Math.round(mins) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
function findFreeSlot(targetDay, desiredStart, len) {
  let start = parseTime(desiredStart || '16:00');
  for (let guard = 0; guard < 40; guard += 1) {
    const end = start + len;
    if (end > 23 * 60 + 30) return null;
    const conflict = (targetDay.blocks || []).some((b) => {
      if (b.type === 'break') return false;
      const bs = parseTime(b.start);
      const be = parseTime(b.end) || bs + Number(b.minutes || 0);
      return start < be && end > bs;
    });
    if (!conflict) return { start: fmtTime(start), end: fmtTime(end) };
    start += 15;
  }
  return null;
}

/** Move missed study blocks into the next free, allowed slots. Pure function. */
function moveMissedBlocks(scheduleRow, onlyIds = null) {
  const today = todayISO();
  const inputs = scheduleRow.inputs || {};
  const week = scheduleRow.schedule || {};
  const srcDays = (week.days || []).map((d) => ({ ...d, blocks: (d.blocks || []).map((b) => ({ ...b })) }));
  const allowed = inputs.days?.length ? inputs.days : ALL_DAYS;
  const len = Number(inputs.session_length) || 45;
  const dailyHours = Number(inputs.daily_hours) || 2;
  const maxPerDay = Math.max(1, Math.floor((dailyHours * 60 + 10) / (len + 10)));
  const collected = [];

  for (const day of srcDays) {
    day.blocks = day.blocks.filter((b) => {
      const isMissed = b.type === 'study' && !b.done && (b.missed || day.date < today);
      const chosen = isMissed && (!onlyIds || onlyIds.has(b.id));
      if (chosen) {
        collected.push({ block: b, from: day.date });
        return false;
      }
      return true;
    });
  }

  const moved = [];
  const remaining = [];
  for (const item of collected) {
    let placed = false;
    for (let offset = 0; offset < 21 && !placed; offset += 1) {
      const date = todayISO(addDays(new Date(`${today}T00:00:00`), offset));
      const key = DAY_KEYS[new Date(`${date}T00:00:00`).getDay()];
      if (!allowed.includes(key)) continue;
      let target = srcDays.find((d) => d.date === date);
      if (!target) {
        target = { date, blocks: [] };
        srcDays.push(target);
      }
      const studyCount = target.blocks.filter((b) => b.type === 'study').length;
      if (studyCount >= maxPerDay) continue;
      const slot = findFreeSlot(target, item.block.start || '16:00', Number(item.block.minutes) || len);
      if (!slot) continue;
      target.blocks.push({ ...item.block, ...slot, done: false, missed: false, rescheduledFrom: item.from });
      target.blocks.sort((a, b) => parseTime(a.start) - parseTime(b.start));
      moved.push({ id: item.block.id, date });
      placed = true;
    }
    if (!placed) {
      const orig = srcDays.find((d) => d.date === item.from);
      if (orig) orig.blocks.push({ ...item.block, missed: true });
      remaining.push(item.block.id);
    }
  }
  srcDays.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  return { schedule: { ...week, days: srcDays }, moved, remaining };
}

function isBlockMissed(block, date, today) {
  return block.type === 'study' && !block.done && (block.missed || (date && date < today));
}

function normalizeSchedule(data, weekStart) {
  const rawDays = Array.isArray(data?.days) ? data.days : [];
  const start = new Date(`${weekStart}T00:00:00`);
  const days = rawDays.slice(0, 7).map((d, di) => {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(d?.date || '')) ? d.date : todayISO(addDays(start, di));
    const blocks = (Array.isArray(d?.blocks) ? d.blocks : [])
      .map((b, bi) => {
        const type = b?.type === 'break' ? 'break' : 'study';
        const startTime = /^\d{1,2}:\d{2}$/.test(String(b?.start || '')) ? String(b.start).padStart(5, '0') : '16:00';
        const minutes = Math.max(5, Math.min(240, Number(b?.minutes) || (type === 'break' ? 10 : 45)));
        const endTime = /^\d{1,2}:\d{2}$/.test(String(b?.end || '')) ? String(b.end).padStart(5, '0') : fmtTime(parseTime(startTime) + minutes);
        return {
          id: `${date}_${bi}_${String(b?.id || bi)}`,
          subjectId: b?.subjectId || b?.subject_id || null,
          subjectTitle: String(b?.subjectTitle || b?.subject_title || (type === 'break' ? 'Break' : 'Study')),
          topic: String(b?.topic || ''),
          start: startTime,
          end: endTime,
          minutes: type === 'break' ? Math.min(30, minutes) : minutes,
          type,
          done: false,
          completedAt: null,
          missed: false,
        };
      })
      .sort((a, b) => parseTime(a.start) - parseTime(b.start));
    return { date, blocks };
  });
  if (!days.length) throw new AppError('invalidJson');
  return {
    weekStart: /^\d{4}-\d{2}-\d{2}$/.test(String(data?.weekStart || '')) ? data.weekStart : weekStart,
    days,
    tips: Array.isArray(data?.tips) ? data.tips.map(String).slice(0, 4) : [],
  };
}

export default function SchedulePage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const dispatch = useDispatch();
  const timer = useSelector(selectTimer);
  const { data: subjects = [], isLoading: subjectsLoading } = useSubjects();
  const { data: schedule, isLoading: scheduleLoading } = useSchedule();
  const { data: analytics } = useAnalytics();
  const saveSchedule = useSaveSchedule();
  const completeSession = useCompleteScheduleSession();
  const [cooling, startCooldown] = useCooldown(4000);

  const activeSubjects = useMemo(() => subjects.filter((s) => !s.archived), [subjects]);
  const savedInputs = schedule?.inputs || {};
  const [days, setDays] = useState(() => (Array.isArray(savedInputs.days) && savedInputs.days.length ? savedInputs.days : ['mon', 'tue', 'wed', 'thu', 'sat', 'sun']));
  const [dailyHours, setDailyHours] = useState(Number(savedInputs.daily_hours) || 2);
  const [sessionLength, setSessionLength] = useState(Number(savedInputs.session_length) || 45);
  const [generating, setGenerating] = useState(false);
  const [rebalancing, setRebalancing] = useState(false);
  const [completingId, setCompletingId] = useState(null);
  const abortRef = useRef(null);
  const hydratedRef = useRef(false);

  useEffect(() => {
    if (hydratedRef.current || !schedule) return;
    hydratedRef.current = true;
    const inp = schedule.inputs || {};
    if (Array.isArray(inp.days) && inp.days.length) setDays(inp.days);
    if (inp.daily_hours) setDailyHours(Number(inp.daily_hours));
    if (inp.session_length) setSessionLength(Number(inp.session_length));
  }, [schedule]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const weakAreas = useMemo(
    () =>
      (analytics?.subjects || [])
        .slice()
        .sort((a, b) => a.accuracy - b.accuracy)
        .slice(0, 3)
        .map((s) => ({ subjectId: s.subject_id, weight: Math.max(1, 100 - (Number(s.accuracy) || 0)), accuracy: s.accuracy })),
    [analytics],
  );

  const today = todayISO();
  const studyBlocks = useMemo(() => {
    const list = [];
    for (const day of schedule?.schedule?.days || []) {
      for (const b of day.blocks || []) if (b.type === 'study') list.push({ ...b, date: day.date });
    }
    return list;
  }, [schedule]);
  const missedBlocks = studyBlocks.filter((b) => isBlockMissed(b, b.date, today));
  const doneCount = studyBlocks.filter((b) => b.done).length;
  const upcomingCount = studyBlocks.filter((b) => !b.done && b.date >= today && !b.missed).length;

  const toggleDay = (key) => setDays((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));

  const generate = async () => {
    if (generating || cooling) return;
    if (!activeSubjects.length) { notify.warning(t('schedule.noSubjects')); return; }
    if (!days.length) { notify.warning(t('schedule.selectDays')); return; }
    if (dailyHours < 1 || dailyHours > 12) { notify.warning(t('schedule.hoursRange')); return; }
    setGenerating(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const weekStart = todayISO(startOfWeek());
    const inputs = { days, daily_hours: dailyHours, session_length: sessionLength, week_start: weekStart, start_date: today };
    try {
      const res = await runAi(
        'generate_schedule',
        {
          inputs,
          subjects: activeSubjects.map((s) => ({ id: s.id, title: s.title, priority: s.priority, exam_date: s.exam_date, progress: s.progress })),
          weak_areas: weakAreas,
          exam_deadlines: activeSubjects.filter((s) => s.exam_date).map((s) => ({ title: s.title, date: s.exam_date })),
        },
        { signal: ctrl.signal, language: lang },
      );
      if (res.fallbackTriggered) notify.fallback(res.modelUsed);
      const clean = normalizeSchedule(res.data, weekStart);
      await saveSchedule.mutateAsync({
        id: schedule?.id || null,
        week_start: clean.weekStart,
        inputs: { days, daily_hours: dailyHours, session_length: sessionLength },
        schedule: { days: clean.days, tips: clean.tips },
      });
      notify.success(t('schedule.generated'));
      startCooldown();
    } catch (error) {
      if (error?.code !== 'cancelled') {
        notify.error(error);
        startCooldown();
      }
    } finally {
      setGenerating(false);
    }
  };

  const rebalance = async (onlyId = null) => {
    if (!schedule || rebalancing) return;
    if (!missedBlocks.length) { notify.info(t('schedule.noMissed')); return; }
    setRebalancing(true);
    const result = moveMissedBlocks(schedule, onlyId ? new Set([onlyId]) : null);
    try {
      if (!result.moved.length) {
        notify.info(t('schedule.noMissed'));
        return;
      }
      await saveSchedule.mutateAsync({
        id: schedule.id,
        week_start: schedule.week_start,
        inputs: schedule.inputs || {},
        schedule: result.schedule,
      });
      if (onlyId) notify.success(t('schedule.sessionRescheduled', { date: formatDate(result.moved[0].date, lang, { year: false }) }));
      else notify.success(t('schedule.rebalanced'));
    } catch {
      /* handled in hook */
    } finally {
      setRebalancing(false);
    }
  };

  const markDone = async (block) => {
    if (!schedule || completingId) return;
    setCompletingId(block.id);
    try {
      const result = await completeSession.mutateAsync({ scheduleId: schedule.id, sessionId: block.id, subjectId: block.subjectId });
      if (!result?.already_done) notify.success(t('schedule.sessionDone', { xp: result?.xp_awarded ?? 15 }), { toastId: 'session-done' });
    } catch {
      /* handled in hook */
    } finally {
      setCompletingId(null);
    }
  };

  /* ---------------- timer helpers ---------------- */
  const fullDuration = (timer.mode === 'focus' ? timer.focusMinutes : timer.mode === 'longBreak' ? timer.longBreakMinutes : timer.breakMinutes) * 60;
  const timerProgress = fullDuration ? Math.max(0, Math.min(100, Math.round(((fullDuration - timer.remaining) / fullDuration) * 100))) : 0;
  const focusSubjectValue = timer.subjectId || 'general';
  const startOrResume = () => {
    if (timer.running) return;
    if (timer.remaining < fullDuration) dispatch(resumeTimer());
    else dispatch(startTimer({ subjectId: timer.subjectId || null }));
  };

  if (subjectsLoading || scheduleLoading) {
    return (
      <div>
        <PageHeader title={t('schedule.title')} subtitle={t('schedule.subtitle')} />
        <div className="grid gap-5 lg:grid-cols-2"><Skeleton className="h-80 w-full rounded-xl" /><Skeleton className="h-80 w-full rounded-xl" /></div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader title={t('schedule.title')} subtitle={t('schedule.subtitle')} />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]">
        <section className="card-mono p-5">
          <div className="mb-4 flex items-start gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground"><CalendarDays className="h-4 w-4" strokeWidth={1.9} /></span>
            <div>
              <h2 className="text-sm font-semibold">{schedule ? t('schedule.regenerate') : t('schedule.generate')}</h2>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{t('schedule.emptyHint')}</p>
            </div>
          </div>

          <div className="space-y-4">
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('schedule.availableDays')}</p>
              <div className="flex flex-wrap gap-1.5">
                {WEEK_DAYS.map((d) => {
                  const on = days.includes(d.key);
                  return (
                    <button
                      key={d.key}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleDay(d.key)}
                      className={cn('h-9 min-w-[54px] rounded-lg border px-2.5 text-xs font-medium transition-colors', on ? 'border-2 border-foreground bg-muted' : 'text-muted-foreground hover:bg-accent')}
                    >
                      {t(`schedule.${d.key}`)}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="font-semibold uppercase tracking-wide text-muted-foreground">{t('schedule.dailyHours')}</span>
                <span className="font-bold tabular-nums">{formatNumber(dailyHours, lang)} {t('common.hours')}</span>
              </div>
              <input type="range" min="1" max="8" step="0.5" value={dailyHours} onChange={(e) => setDailyHours(Number(e.target.value))} className="h-2 w-full cursor-pointer appearance-none rounded-full bg-muted accent-foreground" aria-label={t('schedule.dailyHours')} />
            </div>

            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('schedule.sessionLength')}</p>
              <Segmented
                value={sessionLength}
                onChange={setSessionLength}
                options={[
                  { value: 25, label: t('schedule.minutes', { n: formatNumber(25, lang) }) },
                  { value: 45, label: t('schedule.minutes', { n: formatNumber(45, lang) }) },
                  { value: 60, label: t('schedule.minutes', { n: formatNumber(60, lang) }) },
                  { value: 90, label: t('schedule.minutes', { n: formatNumber(90, lang) }) },
                ]}
                ariaLabel={t('schedule.sessionLength')}
              />
            </div>

            <div className="rounded-lg border bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground">
              <p className="font-semibold text-foreground">{formatNumber(activeSubjects.length, lang)} {t('common.subjects')}</p>
              <p className="mt-0.5">
                {activeSubjects.length
                  ? activeSubjects.slice(0, 4).map((s) => `${s.title}${s.exam_date ? ` (${formatDate(s.exam_date, lang, { year: false })})` : ''}`).join(' · ')
                  : t('schedule.noSubjects')}
              </p>
              {weakAreas.length ? <p className="mt-1.5">{t('schedule.tipWeak')}: {weakAreas.map((w) => `${activeSubjects.find((s) => s.id === w.subjectId)?.title || ''} (${formatPercentSafe(w.accuracy, lang)})`).join(' · ')}</p> : null}
            </div>

            <Button size="lg" className="w-full" onClick={generate} disabled={generating || cooling || !activeSubjects.length}>
              {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : schedule ? <RefreshCw className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}
              {generating ? t('schedule.generating') : schedule ? t('schedule.regenerate') : t('schedule.generate')}
            </Button>
          </div>
        </section>

        <section className="card-mono flex flex-col p-5">
          <div className="mb-3 flex items-start justify-between gap-2">
            <div className="flex items-start gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border"><TimerIcon className="h-4 w-4" strokeWidth={1.9} /></span>
              <div>
                <h2 className="text-sm font-semibold">{t('schedule.focusTimer')}</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">{t('timer.round', { n: formatNumber(timer.round, lang) })}</p>
              </div>
            </div>
            <Badge variant={timer.running ? 'default' : 'outline'}>{timer.running ? t('timer.running') : timer.remaining < fullDuration ? t('timer.paused') : t('timer.idle')}</Badge>
          </div>

          <div className="my-2 flex flex-1 flex-col items-center justify-center rounded-xl border-2 border-foreground px-4 py-5">
            <Segmented
              size="sm"
              value={timer.mode}
              onChange={(v) => dispatch(setTimerMode(v))}
              options={[
                { value: 'focus', label: t('timer.focus') },
                { value: 'shortBreak', label: t('timer.shortBreak') },
                { value: 'longBreak', label: t('timer.longBreak') },
              ]}
              ariaLabel={t('schedule.focusTimer')}
            />
            <p className="mt-4 font-mono text-6xl font-bold tracking-tighter tabular-nums sm:text-7xl" dir="ltr">{formatClock(timer.remaining)}</p>
            <Progress value={timerProgress} className="mt-4 h-1.5 w-full max-w-xs" />
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              {timer.running ? (
                <Button size="lg" variant="outline" onClick={() => dispatch(pauseTimer())}><Pause className="h-4 w-4" />{t('timer.pause')}</Button>
              ) : (
                <Button size="lg" onClick={startOrResume}><Play className="h-4 w-4" />{timer.remaining < fullDuration ? t('timer.resume') : t('timer.start')}</Button>
              )}
              <Button variant="outline" size="icon" onClick={() => dispatch(resetTimer())} aria-label={t('timer.reset')} title={t('timer.reset')}><RotateCcw className="h-4 w-4" /></Button>
              <Button variant="ghost" size="icon" onClick={() => dispatch(skipTimer())} aria-label={t('timer.skip')} title={t('timer.skip')}><SkipForward className="h-4 w-4 rtl:rotate-180" /></Button>
            </div>
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{t('timer.subject')}</p>
              <Select value={focusSubjectValue} onValueChange={(v) => dispatch(setTimerSubject(v === 'general' ? null : v))}>
                <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="general">{t('timer.general')}</SelectItem>
                  {activeSubjects.map((s) => <SelectItem key={s.id} value={s.id}>{s.title}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{t('schedule.focusMinutes')}</p>
                <Select value={String(timer.focusMinutes)} onValueChange={(v) => dispatch(setDurations({ focusMinutes: Number(v) }))} disabled={timer.running}>
                  <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>{[15, 25, 45, 50, 60].map((n) => <SelectItem key={n} value={String(n)}>{n} {t('common.min')}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div>
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{t('schedule.breakMinutes')}</p>
                <Select value={String(timer.breakMinutes)} onValueChange={(v) => dispatch(setDurations({ breakMinutes: Number(v) }))} disabled={timer.running}>
                  <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>{[5, 10, 15, 20].map((n) => <SelectItem key={n} value={String(n)}>{n} {t('common.min')}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
          </div>
          <p className="mt-2.5 text-[11px] leading-relaxed text-muted-foreground">{t('schedule.rebalanceHint')}</p>
        </section>
      </div>

      <section className="mt-6">
        {!schedule ? (
          <EmptyState icon={CalendarDays} title={t('schedule.empty')} description={t('schedule.emptyHint')} />
        ) : (
          <div className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-base font-bold tracking-tight">{t('schedule.weeklyPlan')}</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">{t('schedule.weekOf', { date: formatDate(schedule.week_start, lang) })}</p>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <Badge variant="secondary">{t('schedule.doneCount', { n: formatNumber(doneCount, lang) })}</Badge>
                  <Badge variant="outline">{t('schedule.upcomingCount', { n: formatNumber(upcomingCount, lang) })}</Badge>
                  {missedBlocks.length ? <Badge variant="default" className="gap-1"><AlertTriangle className="h-3 w-3" />{t('schedule.missedCount', { n: formatNumber(missedBlocks.length, lang) })}</Badge> : null}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {missedBlocks.length ? (
                  <Button variant="outline" size="sm" onClick={() => rebalance(null)} disabled={rebalancing}>
                    {rebalancing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Shuffle className="h-3.5 w-3.5" />}
                    {rebalancing ? t('schedule.rebalancing') : t('schedule.rebalance')}
                  </Button>
                ) : null}
                <Badge variant="outline" className="gap-1"><Clock3 className="h-3 w-3" />{formatNumber(studyBlocks.length, lang)} {t('schedule.sessions')}</Badge>
              </div>
            </div>

            <div className="grid gap-3 lg:grid-cols-2">
              {(schedule.schedule?.days || []).map((day) => {
                const isToday = day.date === today;
                const isPast = day.date < today;
                return (
                  <article key={day.date} className={cn('card-mono p-4', isToday && 'border-2 border-foreground')}>
                    <div className="mb-2.5 flex items-center justify-between gap-2">
                      <h3 className="flex items-center gap-2 text-sm font-semibold">
                        {formatDate(day.date, lang, { weekday: 'short', year: false })}
                        {isToday ? <Badge variant="default">{t('common.today')}</Badge> : null}
                        {isPast && !isToday ? <Badge variant="outline">{t('schedule.missed')}</Badge> : null}
                      </h3>
                      <span className="text-[11px] text-muted-foreground">{formatNumber((day.blocks || []).filter((b) => b.type === 'study').length, lang)} {t('schedule.sessions')}</span>
                    </div>
                    {day.blocks?.length ? (
                      <ul className="space-y-2">
                        {day.blocks.map((b) => {
                          if (b.type === 'break') {
                            return (
                              <li key={b.id} className="flex items-center gap-2.5 rounded-lg border border-dashed px-3 py-2 text-xs text-muted-foreground">
                                <Coffee className="h-3.5 w-3.5 shrink-0" />
                                <span className="font-mono tabular-nums" dir="ltr">{b.start}–{b.end}</span>
                                <span className="truncate">{t('schedule.breakBlock')}</span>
                              </li>
                            );
                          }
                          const missed = isBlockMissed(b, day.date, today);
                          return (
                            <li key={b.id} className={cn('flex items-start gap-2.5 rounded-lg border p-3', b.done && 'bg-muted/50', missed && 'border-2 border-foreground')}>
                              <button
                                type="button"
                                onClick={() => !b.done && markDone(b)}
                                disabled={b.done || completingId === b.id}
                                aria-label={b.done ? t('schedule.done') : t('schedule.markDone')}
                                aria-pressed={b.done}
                                className="mt-0.5 shrink-0 rounded-full text-foreground transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-90 disabled:cursor-default"
                              >
                                {completingId === b.id ? <Loader2 className="h-[18px] w-[18px] animate-spin" /> : b.done ? <CheckCircle2 className="h-[18px] w-[18px]" strokeWidth={2} /> : <Circle className="h-[18px] w-[18px] text-muted-foreground" strokeWidth={1.8} />}
                              </button>
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                  <span className="font-mono text-[11px] font-semibold tabular-nums text-muted-foreground" dir="ltr">{b.start}–{b.end}</span>
                                  <span className={cn('truncate text-sm font-semibold', b.done && 'text-muted-foreground line-through decoration-1')}>{b.subjectTitle}</span>
                                </div>
                                <p className="mt-0.5 truncate text-xs text-muted-foreground">{b.topic} · {t('schedule.minutes', { n: formatNumber(b.minutes, lang) })}</p>
                                {missed ? (
                                  <Button size="sm" variant="outline" className="mt-2 h-7 px-2 text-[11px]" onClick={() => rebalance(b.id)} disabled={rebalancing}>
                                    <Shuffle className="h-3 w-3" />{t('schedule.reschedule')}
                                  </Button>
                                ) : null}
                              </div>
                              {b.done ? <Badge variant="secondary" className="shrink-0">{t('schedule.done')}</Badge> : missed ? <Badge variant="default" className="shrink-0">{t('schedule.missed')}</Badge> : <Badge variant="outline" className="shrink-0">{t('schedule.upcoming')}</Badge>}
                            </li>
                          );
                        })}
                      </ul>
                    ) : (
                      <p className="rounded-lg border border-dashed px-3 py-4 text-center text-xs text-muted-foreground">{t('schedule.noPlanToday')}</p>
                    )}
                  </article>
                );
              })}
            </div>

            {schedule.schedule?.tips?.length ? (
              <div className="card-mono p-5">
                <h3 className="mb-2.5 flex items-center gap-2 text-sm font-semibold"><Lightbulb className="h-4 w-4" strokeWidth={1.9} />{t('schedule.tips')}</h3>
                <ul className="grid gap-2 text-sm leading-relaxed sm:grid-cols-2">
                  {schedule.schedule.tips.map((tip, i) => (
                    <li key={i} className="flex items-start gap-2 rounded-lg bg-muted/50 p-3"><ChevronRight className="mt-0.5 h-4 w-4 shrink-0 rtl:rotate-180" />{tip}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        )}
      </section>
    </div>
  );
}

function formatPercentSafe(value, lang) {
  const n = Math.round(Number(value) || 0);
  try {
    return new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-US', { style: 'percent', maximumFractionDigits: 0 }).format(n / 100);
  } catch {
    return `${n}%`;
  }
}
