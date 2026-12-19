import { FREEZE_COST, MAX_FREEZE_TOKENS, XP_RULES } from './constants';

export const MAX_LEVEL = 8;

/** Total XP needed to reach a level. Level 1 starts at 0. */
export function xpForLevel(level) {
  const l = Math.max(1, Math.min(MAX_LEVEL, Math.floor(level)));
  return 100 * (l - 1) * (l - 1);
}

export function levelFromXp(xp) {
  const total = Math.max(0, Number(xp) || 0);
  let level = 1;
  for (let l = 2; l <= MAX_LEVEL; l += 1) {
    if (total >= xpForLevel(l)) level = l;
    else break;
  }
  return level;
}

export function levelProgress(xp) {
  const total = Math.max(0, Number(xp) || 0);
  const level = levelFromXp(total);
  if (level >= MAX_LEVEL) {
    return { level, current: total - xpForLevel(MAX_LEVEL), next: 0, percent: 100, isMax: true };
  }
  const floor = xpForLevel(level);
  const ceil = xpForLevel(level + 1);
  const current = total - floor;
  const next = ceil - floor;
  return {
    level,
    current,
    next,
    percent: Math.min(100, Math.round((current / next) * 100)),
    isMax: false,
  };
}

export const BADGES = [
  { key: 'first_quiz', icon: 'ClipboardCheck' },
  { key: 'perfect_score', icon: 'Award' },
  { key: 'streak_3', icon: 'Flame' },
  { key: 'streak_7', icon: 'Flame' },
  { key: 'streak_30', icon: 'Crown' },
  { key: 'mistake_crusher', icon: 'Hammer' },
  { key: 'note_master', icon: 'NotebookPen' },
  { key: 'schedule_keeper', icon: 'CalendarCheck' },
  { key: 'early_scholar', icon: 'Sunrise' },
  { key: 'night_scholar', icon: 'MoonStar' },
  { key: 'card_shark', icon: 'Layers' },
  { key: 'level_5', icon: 'TrendingUp' },
];

export const QUEST_DEFS = [
  { key: 'quiz', titleKey: 'quests.quiz_title', descKey: 'quests.quiz_desc', xp: XP_RULES.dailyQuest, target: 1, metric: 'quizzes' },
  { key: 'notes', titleKey: 'quests.notes_title', descKey: 'quests.notes_desc', xp: XP_RULES.dailyQuest, target: 1, metric: 'notes' },
  { key: 'cards', titleKey: 'quests.cards_title', descKey: 'quests.cards_desc', xp: XP_RULES.dailyQuest, target: 5, metric: 'cards' },
  { key: 'focus', titleKey: 'quests.focus_title', descKey: 'quests.focus_desc', xp: XP_RULES.dailyQuest, target: 25, metric: 'focus_minutes' },
  { key: 'schedule', titleKey: 'quests.schedule_title', descKey: 'quests.schedule_desc', xp: XP_RULES.dailyQuest, target: 1, metric: 'schedule_sessions' },
];

/** Pick 3 quests for a given day, stable for the whole day. */
export function questsForDay(date = new Date()) {
  const dayNumber = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000);
  const start = dayNumber % QUEST_DEFS.length;
  return [0, 1, 2].map((offset) => QUEST_DEFS[(start + offset) % QUEST_DEFS.length]);
}

export function questProgress(quest, metrics = {}) {
  const value = Number(metrics[quest.metric] || 0);
  return {
    value: Math.min(value, quest.target),
    target: quest.target,
    percent: Math.min(100, Math.round((value / quest.target) * 100)),
    done: value >= quest.target,
  };
}

export { FREEZE_COST, MAX_FREEZE_TOKENS };
