import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Flame, Trophy, Snowflake, Sparkles, Lock, CheckCircle2, Circle, ListChecks, Clock3, History, Star, Shield,
  ClipboardCheck, Award, Crown, Hammer, NotebookPen, CalendarCheck, Sunrise, MoonStar, Layers, TrendingUp, Zap,
} from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { StatCard } from '@/components/StatCard';
import { Button } from '@/components/ui/button';
import { Badge, Skeleton } from '@/components/ui/feedback';
import { Progress } from '@/components/ui/radix';
import { useProfile, useAchievements, useXpEvents, useDailyQuests, usePurchaseFreeze } from '@/hooks/queries';
import { BADGES, levelProgress, FREEZE_COST, MAX_FREEZE_TOKENS } from '@/lib/gamification';
import { XP_RULES } from '@/lib/constants';
import { notify } from '@/lib/notify';
import { formatDate, formatNumber, cn } from '@/lib/utils';

const BADGE_ICONS = {
  ClipboardCheck, Award, Flame, Crown, Hammer, NotebookPen, CalendarCheck, Sunrise, MoonStar, Layers, TrendingUp,
};

const REASON_KEY = {
  quiz_complete: 'reasonQuiz',
  quiz_high_score: 'reasonHighScore',
  quiz_perfect: 'reasonPerfect',
  focus_session: 'reasonFocus',
  schedule_session: 'reasonSchedule',
  flashcard_review: 'reasonCards',
  note_written: 'reasonNote',
  daily_quest: 'reasonQuest',
  mistake_mastered: 'reasonMistake',
  freeze_purchase: 'reasonFreeze',
};

export default function RewardsPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const { profile, isLoading } = useProfile();
  const { data: achievements = [] } = useAchievements();
  const { data: xpEvents = [] } = useXpEvents(20);
  const { data: quests = [] } = useDailyQuests();
  const purchaseFreeze = usePurchaseFreeze();

  const xp = useMemo(() => levelProgress(profile?.xp || 0), [profile?.xp]);
  const unlockedMap = useMemo(() => new Map((achievements || []).map((a) => [a.achievement_key, a.unlocked_at])), [achievements]);
  const tokens = Number(profile?.freeze_tokens) || 0;
  const totalXp = Number(profile?.xp) || 0;
  const canBuy = tokens < MAX_FREEZE_TOKENS && totalXp >= FREEZE_COST;

  const buyFreeze = async () => {
    try {
      await purchaseFreeze.mutateAsync();
      notify.success(t('rewards.freezeBought'));
    } catch {
      /* handled in hook */
    }
  };

  const earnList = [
    { label: t('rewards.earnQuiz'), amount: XP_RULES.quizComplete, icon: ClipboardCheck },
    { label: t('rewards.earnHighScore'), amount: XP_RULES.quizHighScore, icon: Star },
    { label: t('rewards.earnFocus'), amount: XP_RULES.focusSession, icon: Clock3 },
    { label: t('rewards.earnCards'), amount: `${XP_RULES.flashcardReview} / ${t('common.page').toLowerCase()}`, icon: Layers },
    { label: t('rewards.earnNote'), amount: XP_RULES.noteWritten, icon: NotebookPen },
    { label: t('rewards.earnQuest'), amount: XP_RULES.dailyQuest, icon: ListChecks },
    { label: t('rewards.earnSchedule'), amount: XP_RULES.scheduleSession, icon: CalendarCheck },
  ];

  if (isLoading && !profile) {
    return (
      <div>
        <PageHeader title={t('rewards.title')} subtitle={t('rewards.subtitle')} />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24 w-full rounded-xl" />)}</div>
        <Skeleton className="mt-5 h-72 w-full rounded-xl" />
      </div>
    );
  }

  return (
    <div>
      <PageHeader title={t('rewards.title')} subtitle={t('rewards.subtitle')} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={Zap} label={t('rewards.xp')} value={formatNumber(totalXp, lang)} />
        <StatCard icon={Trophy} label={t('rewards.level')} value={`${formatNumber(xp.level, lang)} · ${t(`levels.${xp.level}`)}`} />
        <StatCard icon={Flame} label={t('rewards.streak')} value={t('rewards.streakDays', { n: formatNumber(profile?.streak || 0, lang) })} hint={`${t('rewards.longestStreak')}: ${formatNumber(profile?.longest_streak || 0, lang)}`} />
        <StatCard icon={Snowflake} label={t('rewards.freezeTokens')} value={t('rewards.tokenCount', { n: formatNumber(tokens, lang) })} hint={t('rewards.freezeHint')} />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.85fr)]">
        <div className="space-y-5">
          <section className="card-mono p-5">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-3.5">
                <span className="grid h-14 w-14 place-items-center rounded-2xl bg-primary text-primary-foreground"><Trophy className="h-6 w-6" strokeWidth={1.8} /></span>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{t('rewards.rank')} · {t('common.level')} {formatNumber(xp.level, lang)}</p>
                  <h2 className="text-xl font-extrabold tracking-tight">{t(`levels.${xp.level}`)}</h2>
                </div>
              </div>
              <Badge variant="strong" className="w-fit text-sm tabular-nums">{formatNumber(totalXp, lang)} {t('common.xp')}</Badge>
            </div>
            <div className="mt-5">
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="font-medium text-muted-foreground">{t('rewards.progressToNext')}</span>
                <span className="font-semibold tabular-nums">{xp.isMax ? t('rewards.maxLevel') : t('rewards.xpToNext', { current: formatNumber(xp.current, lang), next: formatNumber(xp.next, lang), level: formatNumber(xp.level + 1, lang) })}</span>
              </div>
              <Progress value={xp.percent} className="h-3" />
            </div>
            <div className="mt-5 grid grid-cols-8 gap-1" aria-hidden="true">
              {[1, 2, 3, 4, 5, 6, 7, 8].map((l) => (
                <div key={l} className={cn('h-1.5 rounded-full', l <= xp.level ? 'bg-primary' : 'bg-muted')} />
              ))}
            </div>
          </section>

          <section className="card-mono p-5">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-semibold"><Shield className="h-4 w-4" strokeWidth={1.9} />{t('rewards.badges')}</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">{t('rewards.badgesCount', { n: formatNumber(unlockedMap.size, lang), total: formatNumber(BADGES.length, lang) })}</p>
              </div>
              <Badge variant="outline" className="tabular-nums">{formatNumber(unlockedMap.size, lang)}/{formatNumber(BADGES.length, lang)}</Badge>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {BADGES.map((b) => {
                const unlockedAt = unlockedMap.get(b.key);
                const Icon = BADGE_ICONS[b.icon] || Award;
                return (
                  <article key={b.key} className={cn('relative flex flex-col rounded-xl border p-4', unlockedAt ? 'border-2 border-foreground bg-background' : 'border-dashed bg-muted/20')}>
                    <div className="flex items-start justify-between gap-2">
                      <span className={cn('grid h-10 w-10 place-items-center rounded-full border', unlockedAt ? 'bg-primary text-primary-foreground' : 'text-muted-foreground')}>
                        <Icon className="h-[18px] w-[18px]" strokeWidth={1.8} />
                      </span>
                      <Badge variant={unlockedAt ? 'default' : 'outline'} className="gap-1">
                        {unlockedAt ? <Sparkles className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
                        {unlockedAt ? t('rewards.unlocked') : t('rewards.locked')}
                      </Badge>
                    </div>
                    <h3 className={cn('mt-3 text-sm font-semibold', !unlockedAt && 'text-muted-foreground')}>{t(`badges.${b.key}.name`)}</h3>
                    <p className="mt-1 flex-1 text-xs leading-relaxed text-muted-foreground">{t(`badges.${b.key}.desc`)}</p>
                    {unlockedAt ? <p className="mt-2.5 border-t pt-2 text-[10px] text-muted-foreground">{t('rewards.unlockedOn', { date: formatDate(unlockedAt, lang) })}</p> : null}
                  </article>
                );
              })}
            </div>
          </section>
        </div>

        <div className="space-y-5">
          <section className="card-mono p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold"><Snowflake className="h-4 w-4" strokeWidth={1.9} />{t('rewards.freezeTokens')}</h2>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{t('rewards.freezeHint')}</p>
            <div className="mt-4 flex items-center gap-2">
              {Array.from({ length: MAX_FREEZE_TOKENS }).map((_, i) => (
                <span key={i} className={cn('grid h-11 w-11 place-items-center rounded-full border-2', i < tokens ? 'border-foreground bg-primary text-primary-foreground' : 'border-dashed text-muted-foreground')}>
                  <Snowflake className="h-4 w-4" strokeWidth={1.9} />
                </span>
              ))}
              <span className="ms-auto text-2xl font-extrabold tabular-nums">{formatNumber(tokens, lang)}<span className="text-sm font-medium text-muted-foreground">/{formatNumber(MAX_FREEZE_TOKENS, lang)}</span></span>
            </div>
            <Button className="mt-4 w-full" variant={canBuy ? 'default' : 'outline'} onClick={buyFreeze} disabled={!canBuy || purchaseFreeze.isPending}>
              {purchaseFreeze.isPending ? <Loader2Icon /> : <Snowflake className="h-4 w-4" />}
              {tokens >= MAX_FREEZE_TOKENS ? t('rewards.tokenCount', { n: formatNumber(tokens, lang) }) : t('rewards.buyFreeze', { cost: formatNumber(FREEZE_COST, lang) })}
            </Button>
            {!canBuy && tokens < MAX_FREEZE_TOKENS ? <p className="mt-2 text-center text-[11px] text-muted-foreground">{t('rewards.freezeNotEnough')}</p> : null}
          </section>

          <section className="card-mono p-5">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold"><ListChecks className="h-4 w-4" strokeWidth={1.9} />{t('rewards.dailyQuests')}</h2>
            <ul className="space-y-2">
              {quests.map((q) => (
                <li key={q.quest_key || q.key} className={cn('flex items-start gap-2.5 rounded-lg border p-3', q.completed && 'bg-muted/50')}>
                  {q.completed ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <Circle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className={cn('text-xs font-medium', q.completed && 'text-muted-foreground line-through decoration-1')}>{t(q.titleKey || `quests.${q.quest_key}_title`)}</p>
                      <span className="shrink-0 text-[10px] font-semibold text-muted-foreground">+{formatNumber(q.xp, lang)}</span>
                    </div>
                    {q.target > 1 ? <Progress value={(Number(q.value) / Number(q.target)) * 100} className="mt-2 h-1" /> : null}
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <section className="card-mono p-5">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold"><History className="h-4 w-4" strokeWidth={1.9} />{t('rewards.xpHistory')}</h2>
            {xpEvents.length ? (
              <ul className="divide-y">
                {xpEvents.slice(0, 12).map((e) => (
                  <li key={e.id} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium">{t(`rewards.${REASON_KEY[e.reason] || 'reasonNote'}`)}</p>
                      <p className="text-[10px] text-muted-foreground">{formatDate(e.created_at, lang, { year: false })}</p>
                    </div>
                    <span className={cn('shrink-0 text-xs font-bold tabular-nums', e.amount < 0 && 'text-muted-foreground')} dir="ltr">
                      {e.amount > 0 ? '+' : ''}{formatNumber(e.amount, lang)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-lg border border-dashed p-4 text-xs leading-relaxed text-muted-foreground">{t('rewards.noXp')}</p>
            )}
          </section>

          <section className="card-mono p-5">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold"><Zap className="h-4 w-4" strokeWidth={1.9} />{t('rewards.howToEarn')}</h2>
            <ul className="space-y-1.5">
              {earnList.map((item) => (
                <li key={item.label} className="flex items-center gap-2.5 text-xs">
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md border"><item.icon className="h-3.5 w-3.5" strokeWidth={1.8} /></span>
                  <span className="min-w-0 flex-1 text-muted-foreground">{item.label}</span>
                  <span className="shrink-0 font-bold tabular-nums">+{typeof item.amount === 'number' ? formatNumber(item.amount, lang) : item.amount}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}

function Loader2Icon() {
  return <Sparkles className="h-4 w-4 animate-pulse" />;
}
