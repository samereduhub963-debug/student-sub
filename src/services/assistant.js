import { api } from './api';
import { runAi } from './ai';
import { setThemePalette, setColorMode, setLanguage } from '@/store/uiSlice';
import { resolveThemeMode } from '@/lib/theme';
import { AppError } from '@/lib/errors';
import { notify } from '@/lib/notify';
import { uid, todayISO, startOfWeek, addDays, truncate, formatBytes } from '@/lib/utils';

function minutesOf(time) {
  const [h, m] = String(time || '0:0').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

async function subjectName(subjectId, fallback = '') {
  if (!subjectId) return fallback || 'Study';
  try {
    const subject = await api.getSubject(subjectId);
    if (subject?.title) return subject.title;
  } catch {
    /* ignore */
  }
  return fallback || 'Study';
}

function ensureScheduleShape(current, date) {
  if (current?.schedule && Array.isArray(current.schedule.days)) {
    const row = deepClone(current);
    row.schedule.days = row.schedule.days || [];
    return {
      id: row.id || null,
      week_start: row.week_start || todayISO(startOfWeek(new Date(`${date}T00:00:00`))),
      inputs: row.inputs || { days: ['mon', 'tue', 'wed', 'thu', 'sat', 'sun'], daily_hours: 2, session_length: 45 },
      schedule: row.schedule,
    };
  }
  const weekStart = todayISO(startOfWeek(new Date(`${date}T00:00:00`)));
  const days = Array.from({ length: 7 }, (_, i) => ({ date: todayISO(addDays(new Date(`${weekStart}T00:00:00`), i)), blocks: [] }));
  return {
    id: null,
    week_start: weekStart,
    inputs: { days: ['mon', 'tue', 'wed', 'thu', 'sat', 'sun'], daily_hours: 2, session_length: 45 },
    schedule: { days, tips: [] },
  };
}

function findOrCreateDay(schedule, date) {
  let day = schedule.days.find((d) => d.date === date);
  if (!day) {
    day = { date, blocks: [] };
    schedule.days.push(day);
    schedule.days.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  }
  day.blocks = day.blocks || [];
  return day;
}

async function buildMaterial(subjectId, fallbackTitle = '', fallbackDescription = '') {
  let notes = [];
  let files = [];
  try {
    [notes, files] = await Promise.all([api.listNotes(subjectId), api.listFiles(subjectId)]);
  } catch {
    /* ignore and use the subject title below */
  }
  const parts = [];
  (notes || []).slice(0, 20).forEach((n) => {
    const body = n.content || n.transcript || n.summary || '';
    if (body.trim()) parts.push(`[${n.title || 'Note'}]\n${body}`);
  });
  (files || []).slice(0, 10).forEach((f) => {
    if ((f.extracted_text || '').trim()) parts.push(`[${f.name || 'File'}]\n${f.extracted_text}`);
  });
  let text = parts.join('\n\n').trim();
  if (text.length < 20) text = [fallbackTitle, fallbackDescription].filter(Boolean).join('. ');
  return truncate(text, 15000);
}

function invalid(label) {
  return new AppError('invalidInput', `Assistant action failed: ${label}`);
}

async function runScheduleAction(action, t) {
  const p = action.payload;
  const current = await api.getSchedule();
  if (action.type === 'create_study_block') {
    const row = ensureScheduleShape(current, p.date);
    const day = findOrCreateDay(row.schedule, p.date);
    const minutes = Math.max(5, minutesOf(p.end) - minutesOf(p.start));
    const title = p.subject_title || (await subjectName(p.subject_id));
    day.blocks.push({
      id: uid('blk'),
      subjectId: p.subject_id || null,
      subjectTitle: title,
      topic: p.topic,
      start: p.start,
      end: p.end,
      minutes,
      type: 'study',
      done: false,
      completedAt: null,
      missed: false,
    });
    day.blocks.sort((a, b) => String(a.start).localeCompare(String(b.start)));
    return api.saveSchedule({ id: row.id, week_start: row.week_start, inputs: row.inputs, schedule: row.schedule });
  }

  if (!current?.schedule || !Array.isArray(current.schedule.days)) throw new AppError('notFound');
  const row = ensureScheduleShape(current, p.new_date);
  let block = null;
  for (const day of row.schedule.days) {
    const idx = (day.blocks || []).findIndex((b) => b.id === p.block_id);
    if (idx >= 0) {
      block = day.blocks.splice(idx, 1)[0];
      break;
    }
  }
  if (!block) throw new AppError('notFound');
  const targetDay = findOrCreateDay(row.schedule, p.new_date);
  const updated = {
    ...block,
    start: p.new_start,
    end: p.new_end,
    minutes: Math.max(5, minutesOf(p.new_end) - minutesOf(p.new_start)),
    topic: p.new_topic || block.topic,
    done: false,
    completedAt: null,
    missed: false,
  };
  if (p.subject_id !== undefined) {
    updated.subjectId = p.subject_id || null;
    updated.subjectTitle = p.subject_title || (await subjectName(p.subject_id, updated.subjectTitle));
  } else if (p.subject_title) {
    updated.subjectTitle = p.subject_title;
  }
  targetDay.blocks.push(updated);
  targetDay.blocks.sort((a, b) => String(a.start).localeCompare(String(b.start)));
  return api.saveSchedule({ id: row.id, week_start: row.week_start, inputs: row.inputs, schedule: row.schedule });
}

/**
 * Execute one confirmed assistant action through the normal app API.
 * Every action is allow-listed by the shared Zod schema before this runs.
 * No raw SQL, no source-code edits, and no direct storage deletion.
 */
export async function executeAssistantAction(action, ctx) {
  const { dispatch, qc, i18n } = ctx;
  const t = i18n.t.bind(i18n);
  const lang = i18n.language;
  const p = action.payload || {};
  const actionLabel = t(`assistant.actions.${action.type}`);

  switch (action.type) {
    case 'create_subject': {
      await api.createSubject({
        title: p.title,
        description: p.description || '',
        icon: p.icon || 'BookOpen',
        exam_date: p.exam_date || null,
        priority: p.priority || 'medium',
        progress: p.progress ?? 0,
      });
      break;
    }
    case 'update_subject': {
      const patch = { ...p.patch };
      if (patch.exam_date === '') patch.exam_date = null;
      await api.updateSubject(p.id, patch);
      break;
    }
    case 'delete_subject': {
      await api.deleteSubject(p.id);
      break;
    }
    case 'create_note': {
      await api.createNote({
        subject_id: p.subject_id,
        type: p.type || ((p.transcript || '').trim() && !(p.content || '').trim() ? 'voice' : 'written'),
        title: p.title || t('notes.untitled'),
        content: p.content || '',
        transcript: p.transcript || '',
        summary: p.summary || '',
        storage_path: null,
        mime_type: null,
        size_bytes: 0,
      });
      break;
    }
    case 'update_note': {
      await api.updateNote(p.id, p.patch);
      break;
    }
    case 'delete_note': {
      await api.deleteNote(p.id);
      break;
    }
    case 'create_study_block':
    case 'reschedule_study_block': {
      await runScheduleAction(action, t);
      break;
    }
    case 'generate_quiz': {
      const subject = await api.getSubject(p.subject_id).catch(() => null);
      const content = await buildMaterial(p.subject_id, subject?.title || '', subject?.description || '');
      if (!content || content.length < 2) throw invalid('no_content');
      const res = await runAi(
        'generate_quiz',
        {
          content,
          count: p.count || 8,
          difficulty: p.difficulty || 'mixed',
          types: ['mcq', 'true_false', 'fill_blank', 'short_answer'],
          topics: subject?.title || '',
          subject_title: subject?.title || '',
          title: p.title || '',
        },
        { language: lang },
      );
      if (res.fallbackTriggered) notify.fallback(res.modelUsed);
      const questions = Array.isArray(res.data?.questions) ? res.data.questions : [];
      if (!questions.length) throw new AppError('invalidQuiz');
      await api.saveQuiz({
        subject_id: p.subject_id,
        title: truncate(res.data?.title || p.title || `${subject?.title || t('common.quiz')} — ${t('quizzes.newQuiz')}`, 100),
        difficulty: p.difficulty || 'mixed',
        mode: p.mode || 'practice',
        source_type: 'notes',
        source_label: subject?.title || 'Assistant',
        questions,
      });
      break;
    }
    case 'generate_flashcards': {
      const subject = await api.getSubject(p.subject_id).catch(() => null);
      const content = await buildMaterial(p.subject_id, subject?.title || '', subject?.description || '');
      if (!content || content.length < 2) throw invalid('no_content');
      const res = await runAi(
        'generate_flashcards',
        { content, count: p.count || 10, subject_title: subject?.title || '' },
        { language: lang },
      );
      if (res.fallbackTriggered) notify.fallback(res.modelUsed);
      const raw = Array.isArray(res.data) ? res.data : res.data?.cards;
      const cards = (raw || [])
        .filter((c) => c && typeof c.front === 'string' && typeof c.back === 'string' && c.front.trim() && c.back.trim())
        .slice(0, 30)
        .map((c) => ({ front: c.front.trim(), back: c.back.trim() }));
      if (!cards.length) throw new AppError('invalidJson');
      await api.createFlashcards(p.subject_id, cards);
      break;
    }
    case 'change_appearance': {
      const patch = {};
      if (p.palette) patch.theme_palette = p.palette;
      if (p.color_mode) {
        patch.color_mode = p.color_mode;
        patch.theme = resolveThemeMode(p.color_mode);
      }
      if (p.language) patch.language = p.language;
      await api.updateProfile(patch);
      if (p.palette) dispatch(setThemePalette(p.palette));
      if (p.color_mode) dispatch(setColorMode(p.color_mode));
      if (p.language) {
        dispatch(setLanguage(p.language));
        if (i18n.language !== p.language) await i18n.changeLanguage(p.language);
      }
      break;
    }
    case 'purchase_freeze': {
      await api.purchaseFreeze();
      break;
    }
    case 'storage_cleanup': {
      const results = [];
      if (p.scope === 'audio' || p.scope === 'all') results.push(await api.cleanupAudio());
      if (p.scope === 'pdfs' || p.scope === 'all') results.push(await api.cleanupRawFiles());
      const count = results.reduce((s, r) => s + (Number(r?.count) || 0), 0);
      const freed = results.reduce((s, r) => s + (Number(r?.freed) || 0), 0);
      if (!count) notify.info(t('settings.cleanupNothing'));
      else notify.success(t('assistant.cleanupDone', { count, size: formatBytes(freed, lang) }));
      break;
    }
    default:
      throw invalid('unknown_action');
  }

  qc?.invalidateQueries?.();
  if (action.type !== 'storage_cleanup') {
    notify.success(t('assistant.actionDone', { action: actionLabel }), { toastId: `assistant-${action.type}` });
  }
  return true;
}

/**
 * Demo-mode only workspace snapshot. In Supabase mode the Edge Function
 * loads the workspace directly from Postgres with the verified user id.
 */
export async function collectDemoWorkspace() {
  try {
    const profile = await api.getProfile();
    const subjects = (await api.listSubjects()) || [];
    const active = subjects.filter((s) => !s.archived);
    const [notesBySubject, filesBySubject, cardsBySubject, quizzes, mistakes, attempts, schedule, storage] = await Promise.all([
      Promise.all(active.map((s) => api.listNotes(s.id).catch(() => []))),
      Promise.all(active.map((s) => api.listFiles(s.id).catch(() => []))),
      Promise.all(active.map((s) => api.listFlashcards(s.id).catch(() => []))),
      api.listQuizzes({ limit: 30 }).catch(() => []),
      api.listMistakes({ limit: 40 }).catch(() => []),
      api.listAttempts({ limit: 20 }).catch(() => []),
      api.getSchedule().catch(() => null),
      api.getStorageBreakdown().catch(() => null),
    ]);
    const notes = notesBySubject.flat().slice(0, 60).map((n) => ({
      id: n.id, subject_id: n.subject_id, type: n.type, title: n.title,
      content: truncate(n.content || '', 600), transcript: truncate(n.transcript || '', 400),
      summary: truncate(n.summary || '', 300), size_bytes: n.size_bytes || 0, updated_at: n.updated_at,
    }));
    const files = filesBySubject.flat().slice(0, 40).map((f) => ({
      id: f.id, subject_id: f.subject_id, name: f.name, mime_type: f.mime_type,
      page_count: f.page_count, page_range: f.page_range,
      extracted_text: truncate(f.extracted_text || '', 400), storage_path: Boolean(f.storage_path), size_bytes: f.size_bytes || 0,
    }));
    const flashcards = cardsBySubject.flat().slice(0, 60).map((c) => ({
      id: c.id, subject_id: c.subject_id, front: truncate(c.front || '', 180), back: truncate(c.back || '', 260), due_date: c.due_date,
    }));
    return {
      today: todayISO(),
      profile: profile
        ? {
            id: profile.id, full_name: profile.full_name, language: profile.language, theme: profile.theme,
            theme_palette: profile.theme_palette || 'monochrome', color_mode: profile.color_mode || 'light',
            xp: profile.xp, level: profile.level, streak: profile.streak, longest_streak: profile.longest_streak,
            freeze_tokens: profile.freeze_tokens, daily_goal_minutes: profile.daily_goal_minutes,
            exam_deadlines: profile.exam_deadlines || [], storage_used_bytes: profile.storage_used_bytes,
            storage_cap_bytes: profile.storage_cap_bytes,
          }
        : null,
      subjects: subjects.map((s) => ({
        id: s.id, title: s.title, description: s.description, icon: s.icon, exam_date: s.exam_date,
        priority: s.priority, progress: s.progress, archived: s.archived,
      })),
      notes,
      files,
      quizzes: (quizzes || []).map((q) => ({
        id: q.id, subject_id: q.subject_id, title: q.title, difficulty: q.difficulty, mode: q.mode,
        source_label: q.source_label, questionCount: (q.questions || []).length,
        questions: (q.questions || []).slice(0, 5).map((x) => truncate(x.question || '', 140)),
      })),
      mistakes: (mistakes || []).map((m) => ({
        id: m.id, subject_id: m.subject_id, question: truncate(m.question?.question || '', 180),
        wrong_count: m.wrong_count, resolved: m.resolved, last_wrong_at: m.last_wrong_at,
      })),
      attempts: (attempts || []).map((a) => ({
        id: a.id, subject_id: a.subject_id, quiz_title: a.quiz_title, score: a.score, total: a.total, completed_at: a.completed_at,
      })),
      flashcards,
      schedule: schedule
        ? {
            id: schedule.id, week_start: schedule.week_start, inputs: schedule.inputs,
            days: (schedule.schedule?.days || []).map((d) => ({
              date: d.date,
              blocks: (d.blocks || []).map((b) => ({
                id: b.id, subjectId: b.subjectId, subjectTitle: b.subjectTitle, topic: b.topic,
                start: b.start, end: b.end, minutes: b.minutes, type: b.type, done: b.done,
              })),
            })),
            tips: schedule.schedule?.tips || [],
          }
        : null,
      storage: storage || null,
    };
  } catch {
    return null;
  }
}
