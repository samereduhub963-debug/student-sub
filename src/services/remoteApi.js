import { supabase } from '@/lib/supabase';
import { AppError, toAppError } from '@/lib/errors';
import { todayISO, clamp } from '@/lib/utils';
import { AI_DAILY_LIMIT, STORAGE_SOFT_CAP_BYTES, MAX_AUDIO_SECONDS } from '@/lib/constants';
import { QUEST_DEFS } from '@/lib/gamification';

const BUCKET = 'study-assets';

// Supabase tables use uuid primary keys. Client helpers create ids like
// "note_<uuid>", so keep only the uuid part (or make a new one).
function toUuid(value) {
  if (typeof value === 'string') {
    const match = value.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    if (match) return match[0].toLowerCase();
  }
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return undefined;
}

function db() {
  if (!supabase) throw new AppError('notConfigured', 'Supabase is not configured');
  return supabase;
}

async function requireUser() {
  const { data, error } = await db().auth.getUser();
  if (error || !data?.user) throw new AppError('authExpired', 'Session expired', { status: 401, cause: error });
  return data.user;
}

async function run(fn) {
  try {
    return await fn();
  } catch (error) {
    throw toAppError(error);
  }
}

function unwrap({ data, error }) {
  if (error) throw error;
  return data;
}

function countOf(value) {
  if (Array.isArray(value)) return Number(value[0]?.count || 0);
  return Number(value?.count || 0);
}

async function removeStorage(paths) {
  const list = (paths || []).filter(Boolean);
  if (!list.length || !supabase) return;
  // Storage remove accepts up to 100 paths per call.
  for (let i = 0; i < list.length; i += 100) {
    await supabase.storage.from(BUCKET).remove(list.slice(i, i + 100));
  }
}

export const remoteApi = {
  mode: 'supabase',
  bucket: BUCKET,

  async getProfile() {
    return run(async () => {
      const user = await requireUser();
      let { data, error } = await db().from('profiles').select('*').eq('id', user.id).maybeSingle();
      if (error) throw error;
      if (!data) {
        const { data: created, error: insertError } = await db()
          .from('profiles')
          .insert({ id: user.id, full_name: user.user_metadata?.full_name || '' })
          .select('*')
          .single();
        if (insertError) throw insertError;
        data = created;
      }
      return data;
    });
  },

  async updateProfile(patch) {
    return run(async () => {
      const user = await requireUser();
      const base = { ...patch };
      const { data, error } = await db()
        .from('profiles')
        .update({ ...base, updated_at: new Date().toISOString() })
        .eq('id', user.id)
        .select('*')
        .single();
      if (!error) return data;

      // Older projects may not have the palette columns yet. Keep the choice
      // in the auth user metadata and still save the rest of the patch.
      const message = `${error.message || ''} ${error.details || ''}`.toLowerCase();
      const missingThemeColumns =
        ('theme_palette' in base || 'color_mode' in base) &&
        (/theme_palette|color_mode|could not find|does not exist/.test(message) || error.code === '42703' || error.code === 'PGRST204');
      if (!missingThemeColumns) throw toAppError(error);

      const meta = {};
      if ('theme_palette' in base) meta.theme_palette = base.theme_palette;
      if ('color_mode' in base) meta.color_mode = base.color_mode;
      const rest = { ...base };
      delete rest.theme_palette;
      delete rest.color_mode;
      const retry = await db()
        .from('profiles')
        .update({ ...rest, updated_at: new Date().toISOString() })
        .eq('id', user.id)
        .select('*')
        .single();
      const row = unwrap(retry);
      try {
        await db().auth.updateUser({ data: meta });
      } catch {
        /* metadata copy is optional */
      }
      return { ...row, ...meta };
    });
  },

  async listSubjects() {
    return run(async () => {
      const rows = unwrap(
        await db()
          .from('subjects')
          .select('*, notes(count), files(count), quizzes(count)')
          .order('updated_at', { ascending: false }),
      );
      return (rows || []).map((s) => ({
        ...s,
        _counts: { notes: countOf(s.notes), files: countOf(s.files), quizzes: countOf(s.quizzes) },
        notes: undefined,
        files: undefined,
        quizzes: undefined,
      }));
    });
  },

  async getSubject(id) {
    return run(async () => {
      const { data, error } = await db().from('subjects').select('*').eq('id', id).maybeSingle();
      if (error) throw error;
      return data || null;
    });
  },

  async createSubject(data) {
    return run(async () => {
      const user = await requireUser();
      return unwrap(
        await db()
          .from('subjects')
          .insert({
            user_id: user.id,
            title: data.title,
            description: data.description || '',
            icon: data.icon || 'BookOpen',
            exam_date: data.exam_date || null,
            priority: data.priority || 'medium',
            progress: clamp(Number(data.progress) || 0, 0, 100),
          })
          .select('*')
          .single(),
      );
    });
  },

  async updateSubject(id, patch) {
    return run(async () => {
      return unwrap(await db().from('subjects').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id).select('*').single());
    });
  },

  async deleteSubject(id) {
    return run(async () => {
      const [notes, files] = await Promise.all([
        db().from('notes').select('storage_path').eq('subject_id', id).not('storage_path', 'is', null),
        db().from('files').select('storage_path').eq('subject_id', id).not('storage_path', 'is', null),
      ]);
      const paths = [...(notes.data || []), ...(files.data || [])].map((r) => r.storage_path);
      const { error } = await db().from('subjects').delete().eq('id', id);
      if (error) throw error;
      await removeStorage(paths);
      return true;
    });
  },

  async listNotes(subjectId) {
    return run(async () => unwrap(await db().from('notes').select('*').eq('subject_id', subjectId).order('updated_at', { ascending: false })));
  },

  async createNote(data) {
    return run(async () => {
      const user = await requireUser();
      const id = toUuid(data.id);
      return unwrap(
        await db()
          .from('notes')
          .insert({
            id,
            user_id: user.id,
            subject_id: data.subject_id,
            type: data.type || 'written',
            title: data.title || 'Untitled note',
            content: data.content || '',
            transcript: data.transcript || '',
            summary: data.summary || '',
            storage_path: data.storage_path || null,
            mime_type: data.mime_type || null,
            size_bytes: data.storage_path ? Number(data.size_bytes) || 0 : 0,
          })
          .select('*')
          .single(),
      );
    });
  },

  async updateFlashcard(id, patch) {
    return run(async () => {
      const clean = { updated_at: new Date().toISOString() };
      if (typeof patch?.front === 'string') clean.front = patch.front;
      if (typeof patch?.back === 'string') clean.back = patch.back;
      return unwrap(await db().from('flashcards').update(clean).eq('id', id).select('*').single());
    });
  },

  async deleteQuiz(id) {
    return run(async () => {
      const { error } = await db().from('quizzes').delete().eq('id', id);
      if (error) throw error;
      return true;
    });
  },

  async updateNote(id, patch) {
    return run(async () => {
      const clean = { ...patch, updated_at: new Date().toISOString() };
      if (patch.storage_path === null) clean.size_bytes = 0;
      const { data, error } = await db().from('notes').update(clean).eq('id', id).select('*').single();
      if (error) throw error;
      return data;
    });
  },

  async deleteNote(id) {
    return run(async () => {
      const { data: note } = await db().from('notes').select('storage_path').eq('id', id).maybeSingle();
      const { error } = await db().from('notes').delete().eq('id', id);
      if (error) throw error;
      if (note?.storage_path) await removeStorage([note.storage_path]);
      return true;
    });
  },

  async listFiles(subjectId) {
    return run(async () => unwrap(await db().from('files').select('*').eq('subject_id', subjectId).order('created_at', { ascending: false })));
  },

  async createFile(data) {
    return run(async () => {
      const user = await requireUser();
      return unwrap(
        await db()
          .from('files')
          .insert({
            id: toUuid(data.id),
            user_id: user.id,
            subject_id: data.subject_id,
            name: data.name,
            mime_type: data.mime_type || 'application/octet-stream',
            size_bytes: data.storage_path ? Number(data.size_bytes) || 0 : 0,
            storage_path: data.storage_path || null,
            extracted_text: data.extracted_text || '',
            page_count: Number(data.page_count) || 0,
            page_range: data.page_range || '',
            keep_raw: Boolean(data.storage_path),
          })
          .select('*')
          .single(),
      );
    });
  },

  async deleteFile(id) {
    return run(async () => {
      const { data: file } = await db().from('files').select('storage_path').eq('id', id).maybeSingle();
      const { error } = await db().from('files').delete().eq('id', id);
      if (error) throw error;
      if (file?.storage_path) await removeStorage([file.storage_path]);
      return true;
    });
  },

  async getOrCreateThread(subjectId) {
    return run(async () => {
      const user = await requireUser();
      const { data: existing, error } = await db().from('chat_threads').select('*').eq('subject_id', subjectId).maybeSingle();
      if (error) throw error;
      if (existing) return existing;
      const { data, error: insertError } = await db()
        .from('chat_threads')
        .insert({ user_id: user.id, subject_id: subjectId, title: 'Tutor chat' })
        .select('*')
        .single();
      if (insertError) throw insertError;
      return data;
    });
  },

  async listMessages(threadId, { before = null, limit = 15 } = {}) {
    return run(async () => {
      let query = db().from('chat_messages').select('*').eq('thread_id', threadId);
      if (before) query = query.lt('created_at', before);
      const { data, error } = await query.order('created_at', { ascending: false }).limit(limit + 1);
      if (error) throw error;
      const rows = data || [];
      const hasMore = rows.length > limit;
      return { messages: rows.slice(0, limit).reverse(), hasMore };
    });
  },

  async addMessage({ thread_id, role, content }) {
    return run(async () => {
      const user = await requireUser();
      return unwrap(await db().from('chat_messages').insert({ user_id: user.id, thread_id, role, content }).select('*').single());
    });
  },

  async updateThreadSummary(threadId, rolling_summary) {
    return run(async () => {
      const { error } = await db().from('chat_threads').update({ rolling_summary, updated_at: new Date().toISOString() }).eq('id', threadId);
      if (error) throw error;
      return true;
    });
  },

  async clearThread(threadId) {
    return run(async () => {
      const { error } = await db().from('chat_messages').delete().eq('thread_id', threadId);
      if (error) throw error;
      const { error: updateError } = await db().from('chat_threads').update({ rolling_summary: '', updated_at: new Date().toISOString() }).eq('id', threadId);
      if (updateError) throw updateError;
      return true;
    });
  },

  async listFlashcards(subjectId) {
    return run(async () => unwrap(await db().from('flashcards').select('*').eq('subject_id', subjectId).order('due_date', { ascending: true })));
  },

  async createFlashcards(subjectId, cards) {
    return run(async () => {
      const user = await requireUser();
      const rows = (cards || []).map((c) => ({
        id: toUuid(),
        user_id: user.id,
        subject_id: subjectId,
        front: c.front,
        back: c.back,
        ease: 2.5,
        interval_days: 0,
        repetitions: 0,
        due_date: todayISO(),
      }));
      if (!rows.length) return [];
      return unwrap(await db().from('flashcards').insert(rows).select('*'));
    });
  },

  async createFlashcard(subjectId, card) {
    const rows = await this.createFlashcards(subjectId, [card]);
    return rows[0];
  },

  async reviewFlashcard(cardId, quality) {
    return run(async () => unwrap(await db().rpc('review_flashcard', { p_card_id: cardId, p_quality: clamp(Number(quality) || 0, 0, 5) })));
  },

  async deleteFlashcard(id) {
    return run(async () => {
      const { error } = await db().from('flashcards').delete().eq('id', id);
      if (error) throw error;
      return true;
    });
  },

  async listQuizzes({ subjectId = null, limit = 30 } = {}) {
    return run(async () => {
      let query = db().from('quizzes').select('*, subjects(title), quiz_attempts(count)').order('created_at', { ascending: false }).limit(limit);
      if (subjectId) query = query.eq('subject_id', subjectId);
      const rows = unwrap(await query);
      return (rows || []).map((q) => ({
        ...q,
        subject_title: q.subjects?.title || '',
        attempts_count: countOf(q.quiz_attempts),
        subjects: undefined,
        quiz_attempts: undefined,
      }));
    });
  },

  async getQuiz(id) {
    return run(async () => {
      const { data, error } = await db().from('quizzes').select('*').eq('id', id).maybeSingle();
      if (error) throw error;
      return data || null;
    });
  },

  async saveQuiz(data) {
    return run(async () => {
      const user = await requireUser();
      return unwrap(
        await db()
          .from('quizzes')
          .insert({
            id: toUuid(data.id),
            user_id: user.id,
            subject_id: data.subject_id || null,
            title: data.title || 'Quiz',
            difficulty: data.difficulty || 'mixed',
            mode: data.mode || 'practice',
            source_type: data.source_type || 'topics',
            source_label: data.source_label || '',
            questions: data.questions || [],
          })
          .select('*')
          .single(),
      );
    });
  },

  async submitQuizAttempt({ quiz_id, answers, duration_seconds = 0 }) {
    return run(async () => {
      const data = unwrap(await db().rpc('submit_quiz_attempt', { p_quiz_id: quiz_id, p_answers: answers || [], p_duration_seconds: Math.max(0, Math.round(duration_seconds)) }));
      return data;
    });
  },

  async listAttempts({ limit = 100, subjectId = null } = {}) {
    return run(async () => {
      let query = db().from('quiz_attempts').select('*, quizzes(title, questions, mode)').order('completed_at', { ascending: false }).limit(limit);
      if (subjectId) query = query.eq('subject_id', subjectId);
      const rows = unwrap(await query);
      return (rows || []).map((a) => ({
        ...a,
        quiz_title: a.quizzes?.title || 'Quiz',
        quiz_questions: a.quizzes?.questions || [],
        quiz_mode: a.quizzes?.mode || 'practice',
        quizzes: undefined,
      }));
    });
  },

  async listMistakes({ unresolvedOnly = false, subjectId = null, limit = 100 } = {}) {
    return run(async () => {
      let query = db().from('mistakes').select('*, subjects(title)').order('last_wrong_at', { ascending: false }).limit(limit);
      if (unresolvedOnly) query = query.eq('resolved', false);
      if (subjectId) query = query.eq('subject_id', subjectId);
      const rows = unwrap(await query);
      return (rows || []).map((m) => ({ ...m, subject_title: m.subjects?.title || '', subjects: undefined }));
    });
  },

  async resolveMistake(id) {
    return run(async () => unwrap(await db().rpc('resolve_mistake', { p_id: id })));
  },

  async deleteMistake(id) {
    return run(async () => {
      const { error } = await db().from('mistakes').delete().eq('id', id);
      if (error) throw error;
      return true;
    });
  },

  async getSchedule() {
    return run(async () => {
      const { data, error } = await db().from('study_schedules').select('*').order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (error) throw error;
      return data || null;
    });
  },

  async saveSchedule({ week_start, inputs, schedule, id = null }) {
    return run(async () => {
      const user = await requireUser();
      if (id) {
        return unwrap(await db().from('study_schedules').update({ week_start, inputs, schedule, updated_at: new Date().toISOString() }).eq('id', id).select('*').single());
      }
      return unwrap(await db().from('study_schedules').insert({ user_id: user.id, week_start, inputs, schedule }).select('*').single());
    });
  },

  async completeScheduleSession({ scheduleId, sessionId, subjectId = null }) {
    return run(async () => unwrap(await db().rpc('complete_schedule_session', { p_schedule_id: scheduleId, p_session_id: sessionId, p_subject_id: subjectId })));
  },

  async logStudySession({ subjectId = null, minutes = 25, kind = 'focus', refId = null }) {
    return run(async () => unwrap(await db().rpc('log_study_session', { p_subject_id: subjectId, p_minutes: Math.round(minutes), p_kind: kind, p_ref_id: refId })));
  },

  async purchaseFreeze() {
    return run(async () => unwrap(await db().rpc('purchase_streak_freeze')));
  },

  async listXpEvents(limit = 20) {
    return run(async () => unwrap(await db().from('xp_events').select('*').order('created_at', { ascending: false }).limit(limit)));
  },

  async listAchievements() {
    return run(async () => unwrap(await db().from('user_achievements').select('*').order('unlocked_at', { ascending: false })));
  },

  async getDailyQuests() {
    return run(async () => {
      const rows = unwrap(await db().rpc('get_daily_quests'));
      const list = Array.isArray(rows) ? rows : [];
      return list.map((row) => {
        const def = QUEST_DEFS.find((d) => d.key === row.quest_key) || {};
        return { ...def, ...row };
      });
    });
  },

  async listStudyLogs({ limit = 300 } = {}) {
    return run(async () => unwrap(await db().from('study_logs').select('*').order('created_at', { ascending: false }).limit(limit)));
  },

  async getAnalytics() {
    return run(async () => unwrap(await db().rpc('get_analytics')));
  },

  async getUsage() {
    return run(async () => {
      const user = await requireUser();
      const day = todayISO();
      const { data, error } = await db().from('usage_counters').select('ai_requests').eq('user_id', user.id).eq('day', day).maybeSingle();
      if (error) throw error;
      return { day, ai_requests: Number(data?.ai_requests || 0), limit: AI_DAILY_LIMIT };
    });
  },

  async logFallback(model) {
    return run(async () => {
      const { error } = await db().rpc('log_ai_fallback', { p_model: model });
      if (error) throw error;
      return true;
    });
  },

  async getStorageBreakdown() {
    return run(async () => unwrap(await db().rpc('get_storage_breakdown')));
  },

  async cleanupAudio() {
    return run(async () => {
      const { data, error } = await db().from('notes').select('id, storage_path, size_bytes, transcript').eq('type', 'voice').not('storage_path', 'is', null);
      if (error) throw error;
      const targets = (data || []).filter((r) => (r.transcript || '').trim().length > 0);
      if (!targets.length) return { count: 0, freed: 0 };
      const freed = targets.reduce((s, r) => s + (Number(r.size_bytes) || 0), 0);
      await removeStorage(targets.map((r) => r.storage_path));
      const { error: updateError } = await db().from('notes').update({ storage_path: null, size_bytes: 0, updated_at: new Date().toISOString() }).in('id', targets.map((r) => r.id));
      if (updateError) throw updateError;
      return { count: targets.length, freed };
    });
  },

  async cleanupRawFiles() {
    return run(async () => {
      const { data, error } = await db().from('files').select('id, storage_path, size_bytes, extracted_text').not('storage_path', 'is', null);
      if (error) throw error;
      const targets = (data || []).filter((r) => (r.extracted_text || '').trim().length > 0);
      if (!targets.length) return { count: 0, freed: 0 };
      const freed = targets.reduce((s, r) => s + (Number(r.size_bytes) || 0), 0);
      await removeStorage(targets.map((r) => r.storage_path));
      const { error: updateError } = await db().from('files').update({ storage_path: null, size_bytes: 0, keep_raw: false }).in('id', targets.map((r) => r.id));
      if (updateError) throw updateError;
      return { count: targets.length, freed };
    });
  },

  async exportData() {
    return run(async () => {
      const user = await requireUser();
      const tables = ['subjects', 'notes', 'files', 'quizzes', 'quiz_attempts', 'mistakes', 'flashcards', 'study_schedules', 'study_logs', 'xp_events', 'user_achievements'];
      const result = { exported_at: new Date().toISOString() };
      const profile = unwrap(await db().from('profiles').select('*').eq('id', user.id).single());
      result.profile = profile;
      const responses = await Promise.all(tables.map((table) => db().from(table).select('*').eq('user_id', user.id)));
      responses.forEach((res, i) => {
        if (res.error) throw res.error;
        result[tables[i]] = res.data || [];
      });
      return result;
    });
  },

  async deleteAccount() {
    return run(async () => {
      const { data, error } = await db().functions.invoke('delete-account', { body: {} });
      if (error) throw error;
      if (data?.error) throw new AppError(data.error.code || 'unknown', data.error.message || 'Delete failed');
      await db().auth.signOut();
      return true;
    });
  },

  async uploadToStorage(path, blob, contentType) {
    return run(async () => {
      const user = await requireUser();
      const { data: profile, error: profileError } = await db().from('profiles').select('storage_used_bytes, storage_cap_bytes').eq('id', user.id).single();
      if (profileError) throw profileError;
      const cap = Number(profile.storage_cap_bytes) || STORAGE_SOFT_CAP_BYTES;
      if (Number(profile.storage_used_bytes || 0) + Number(blob.size || 0) > cap) {
        throw new AppError('storageCap', 'Storage cap reached', { status: 413 });
      }
      const { error } = await db().storage.from(BUCKET).upload(path, blob, {
        contentType: String(contentType || blob.type || 'application/octet-stream').split(';')[0].trim(),
        cacheControl: '31536000',
        upsert: false,
      });
      if (error) {
        const msg = String(error.message || '').toLowerCase();
        if (msg.includes('maximum allowed size') || msg.includes('payload too large')) throw new AppError('fileTooLarge', error.message, { status: 413, cause: error });
        throw error;
      }
      return path;
    });
  },

  async removeFromStorage(paths) {
    return removeStorage(paths);
  },

  async getSignedUrl(path) {
    if (!path || !supabase) return null;
    return run(async () => {
      const { data, error } = await db().storage.from(BUCKET).createSignedUrl(path, 3600);
      if (error) throw error;
      return data?.signedUrl || null;
    });
  },

  async getSignedUrls(paths) {
    const list = (paths || []).filter(Boolean);
    if (!list.length || !supabase) return {};
    return run(async () => {
      const { data, error } = await db().storage.from(BUCKET).createSignedUrls(list, 3600);
      if (error) throw error;
      const map = {};
      (data || []).forEach((item) => {
        if (item.path && item.signedUrl) map[item.path] = item.signedUrl;
      });
      return map;
    });
  },
};

export const remoteConstants = { MAX_AUDIO_SECONDS, BUCKET };
