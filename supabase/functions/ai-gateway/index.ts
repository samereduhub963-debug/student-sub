// =====================================================================
// MonoStudy AI — ai-gateway Edge Function
// Deploy: supabase functions deploy ai-gateway
// Secrets: supabase secrets set GEMINI_API_KEY=...
// Optional secrets: AI_PRIMARY_MODEL, AI_FALLBACK_MODELS, AI_DAILY_LIMIT (0 or unset = no daily limit)
//
// Security model:
//  - GEMINI_API_KEY exists only here (never in VITE_* variables).
//  - Every request needs a valid Supabase user JWT (verified with the admin API).
  //  - Daily usage is counted atomically through increment_ai_usage(). The daily
  //    limit is off by default (AI_DAILY_LIMIT=0); set it to a number to enable it.
//  - Identical requests are served from ai_cache (hash -> jsonb, TTL per action).
//  - Model calls use a fallback chain on 429 / 404 / 5xx / timeout.
//  - JSON tasks get one repair attempt, then a stable error code.
// =====================================================================

import { createClient } from 'npm:@supabase/supabase-js@2';
import { z } from 'npm:zod@3';

// deno-lint-ignore no-explicit-any
type Any = any;

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
};

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || '';
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const GEMINI_API_KEY = Deno.env.get('GEMINI_API_KEY') || '';
const GEMINI_BASE = Deno.env.get('GEMINI_API_BASE') || 'https://generativelanguage.googleapis.com/v1beta';

const PRIMARY_MODEL = Deno.env.get('AI_PRIMARY_MODEL') || 'gemini-3.5-flash-lite';
const FALLBACK_MODELS = (Deno.env.get('AI_FALLBACK_MODELS') || 'gemini-3.8-flash,gemini-3.6-flash,gemini-3.5-flash')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
// 0 = no daily limit. Set AI_DAILY_LIMIT to a positive number to enable one.
const RAW_DAILY_LIMIT = Number(Deno.env.get('AI_DAILY_LIMIT') || 0) || 0;
const DAILY_LIMIT = RAW_DAILY_LIMIT > 0 ? Math.max(5, Math.min(100000, RAW_DAILY_LIMIT)) : 0;
// Passed to increment_ai_usage() when the limit is off, so the counter still increases but never blocks.
const UNLIMITED_COUNTER_LIMIT = 2147483647;
const MAX_BODY_BYTES = 12 * 1024 * 1024;
const MODEL_TIMEOUT_MS = 45_000;

const ACTIONS = [
  'generate_quiz',
  'generate_flashcards',
  'chat_tutor',
  'analyze_performance',
  'generate_schedule',
  'summarize_notes',
  'transcribe_or_ocr',
  'assistant_chat',
] as const;

const TTL_SECONDS: Record<string, number> = {
  generate_quiz: 12 * 3600,
  generate_flashcards: 12 * 3600,
  chat_tutor: 3600,
  analyze_performance: 6 * 3600,
  generate_schedule: 2 * 3600,
  summarize_notes: 24 * 3600,
  transcribe_or_ocr: 24 * 3600,
  assistant_chat: 0,
};

const QUIZ_TYPES = ['mcq', 'true_false', 'fill_blank', 'short_answer'];
const DIFFICULTIES = ['easy', 'medium', 'hard', 'mixed'];
const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

// ---------------------------------------------------------------------
// Errors + small helpers
// ---------------------------------------------------------------------

class GatewayError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status = 400) {
    super(message);
    this.name = 'GatewayError';
    this.code = code;
    this.status = status;
  }
}

function jsonResponse(body: Any, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8', ...extra },
  });
}

function fail(code: string, message: string, status: number): Response {
  return jsonResponse({ error: { code, message } }, status);
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function str(value: Any, max = 4000): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function normLang(value: Any): 'en' | 'ar' {
  return value === 'ar' ? 'ar' : 'en';
}

function langName(lang: 'en' | 'ar'): string {
  return lang === 'ar' ? 'Arabic' : 'English';
}

function isUuid(value: Any): boolean {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function isISODate(value: Any): boolean {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function addDaysISO(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function stableStringify(value: Any): string {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((v) => stableStringify(v)).join(',')}]`;
  return `{${Object.keys(value)
    .filter((k) => value[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`)
    .join(',')}}`;
}

async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function extractJson(text: string): Any {
  const cleaned = String(text || '')
    .replace(/^\uFEFF/, '')
    .replace(/```(?:json|JSON)?/g, '')
    .replace(/```/g, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    /* try to locate the JSON payload */
  }
  const firstObj = cleaned.indexOf('{');
  const firstArr = cleaned.indexOf('[');
  const candidates = [firstObj, firstArr].filter((n) => n >= 0);
  if (!candidates.length) throw new Error('No JSON found');
  const first = Math.min(...candidates);
  const lastObj = cleaned.lastIndexOf('}');
  const lastArr = cleaned.lastIndexOf(']');
  const last = Math.max(lastObj, lastArr);
  if (last <= first) throw new Error('No JSON found');
  return JSON.parse(cleaned.slice(first, last + 1));
}

function languageSystem(lang: 'en' | 'ar'): string {
  return [
    'You are MonoStudy AI, a rigorous, friendly AI assistant for students.',
    `Always write your answer in ${langName(lang)}.`,
    'Be accurate, clear, and concise. Never invent facts, sources, or quotes.',
    'You can answer questions on any topic (general knowledge, programming, daily life, explanations, writing help, and more). When study material is provided and relevant, base answers about it on that material.',
    'If the provided material is missing or insufficient for a question about the student’s material, say so in one short sentence and still give the best general explanation.',
  ].join(' ');
}

// ---------------------------------------------------------------------
// Model chain + Gemini call
// ---------------------------------------------------------------------

function buildChain(preference: Any): string[] {
  const base = Array.from(new Set([PRIMARY_MODEL, ...FALLBACK_MODELS]));
  const pref = str(preference, 100);
  if (!pref || pref === 'auto' || !base.includes(pref)) return base;
  return [pref, ...base.filter((m) => m !== pref)];
}

async function callGemini(
  model: string,
  system: string,
  parts: Any[],
  config: Record<string, Any>,
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MODEL_TIMEOUT_MS);
  try {
    const res = await fetch(`${GEMINI_BASE}/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': GEMINI_API_KEY,
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        systemInstruction: { parts: [{ text: system }] },
        generationConfig: config,
      }),
      signal: controller.signal,
    });
    const raw = await res.text();
    let json: Any = null;
    try {
      json = raw ? JSON.parse(raw) : null;
    } catch {
      json = null;
    }
    if (!res.ok) {
      const message = json?.error?.message || raw || `Gemini request failed (${res.status})`;
      const err: Any = new Error(message);
      err.status = res.status;
      err.fatal = res.status === 401 || res.status === 403;
      throw err;
    }
    const outParts = json?.candidates?.[0]?.content?.parts || [];
    const text = outParts
      .filter((p: Any) => typeof p?.text === 'string' && !p?.thought)
      .map((p: Any) => p.text)
      .join('');
    if (!text.trim()) {
      const reason = json?.candidates?.[0]?.finishReason || json?.promptFeedback?.blockReason || 'empty response';
      const err: Any = new Error(`Empty AI response (${reason})`);
      err.status = 502;
      throw err;
    }
    return text;
  } catch (error: Any) {
    if (error?.name === 'AbortError') {
      const err: Any = new Error('AI request timed out');
      err.code = 'timeout';
      err.status = 504;
      throw err;
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function callChain(
  chain: string[],
  system: string,
  parts: Any[],
  config: Record<string, Any>,
): Promise<{ text: string; model: string; fallbackTriggered: boolean }> {
  const failures: { model: string; status: number; code: string; message: string }[] = [];
  for (let i = 0; i < chain.length; i += 1) {
    const model = chain[i];
    if (!GEMINI_API_KEY) {
      throw new GatewayError('ai_unavailable', 'The AI service is not configured yet. Add the GEMINI_API_KEY secret to your Supabase project.', 503);
    }
    try {
      const text = await callGemini(model, system, parts, config);
      return { text: text.trim(), model, fallbackTriggered: i > 0 };
    } catch (error: Any) {
      failures.push({
        model,
        status: Number(error?.status) || 0,
        code: String(error?.code || ''),
        message: String(error?.message || error || 'model error'),
      });
      if (error?.fatal) break;
    }
  }
  const statuses = failures.map((f) => f.status);
  if (statuses.includes(429)) {
    throw new GatewayError('rate_limit', 'The AI service is busy right now. Please retry in a moment.', 429);
  }
  if (failures.some((f) => f.code === 'timeout' || f.status === 504 || f.status === 408)) {
    throw new GatewayError('timeout', 'The AI took too long to respond. Please try again.', 504);
  }
  if (statuses.includes(400) || statuses.includes(401) || statuses.includes(403)) {
    throw new GatewayError('ai_unavailable', 'The AI service rejected the request. Check the Gemini API key and model names in the function secrets.', 502);
  }
  throw new GatewayError('ai_unavailable', 'The AI service is temporarily unavailable. Please try again shortly.', 502);
}

// ---------------------------------------------------------------------
// Usage, cache, fallback log
// ---------------------------------------------------------------------

async function consumeUsage(admin: Any, userId: string): Promise<{ allowed: boolean; used: number; limit: number }> {
  const { data, error } = await admin.rpc('increment_ai_usage', {
    p_user: userId,
    p_limit: DAILY_LIMIT || UNLIMITED_COUNTER_LIMIT,
  });
  if (error) {
    throw new GatewayError('ai_unavailable', 'AI usage tracking is not ready. Run supabase/schema.sql in your project.', 503);
  }
  const row = data || {};
  if (!DAILY_LIMIT) return { allowed: true, used: Number(row.used) || 0, limit: 0 };
  return { allowed: row.allowed !== false, used: Number(row.used) || 0, limit: Number(row.limit) || DAILY_LIMIT };
}

async function currentRemaining(admin: Any, userId: string): Promise<number> {
  const day = new Date().toISOString().slice(0, 10);
  const { data } = await admin.from('usage_counters').select('ai_requests').eq('user_id', userId).eq('day', day).maybeSingle();
  if (!DAILY_LIMIT) return 0;
  const used = Number(data?.ai_requests) || 0;
  return Math.max(0, DAILY_LIMIT - used);
}

async function readCache(admin: Any, userId: string, key: string): Promise<Any | null> {
  const { data, error } = await admin
    .from('ai_cache')
    .select('response')
    .eq('user_id', userId)
    .eq('cache_key', key)
    .gt('expires_at', new Date().toISOString())
    .maybeSingle();
  if (error || !data) return null;
  return data.response;
}

async function writeCache(admin: Any, userId: string, key: string, action: string, response: Any, ttlSeconds: number): Promise<void> {
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();
  await admin.from('ai_cache').upsert(
    { user_id: userId, cache_key: key, action, response, expires_at: expiresAt },
    { onConflict: 'user_id,cache_key' },
  );
  // Best-effort cleanup of expired rows for this user.
  admin.from('ai_cache').delete().eq('user_id', userId).lt('expires_at', new Date().toISOString()).then(() => {}, () => {});
}

async function logFallback(admin: Any, userId: string, model: string): Promise<void> {
  try {
    const { data } = await admin.from('profiles').select('ai_fallback_log').eq('id', userId).maybeSingle();
    const current = Array.isArray(data?.ai_fallback_log) ? data.ai_fallback_log : [];
    const next = [{ model, at: new Date().toISOString() }, ...current].slice(0, 10);
    await admin.from('profiles').update({ ai_fallback_log: next }).eq('id', userId);
  } catch {
    /* logging must never break the AI response */
  }
}

// ---------------------------------------------------------------------
// Generic task runner: cache -> usage -> model chain -> parse/repair -> cache
// ---------------------------------------------------------------------

type TaskOptions = {
  action: string;
  input: Any;
  system: string;
  parts: Any[];
  config: Record<string, Any>;
  ttl?: number;
  parse?: (text: string) => Any;
  wrap?: (text: string) => Any;
  repairPrompt?: (previousText: string) => string;
  originalPrompt?: string;
};

type TaskResult = {
  data: Any;
  modelUsed: string;
  fallbackTriggered: boolean;
  cached: boolean;
  remaining: number;
};

async function runTask(ctx: { admin: Any; userId: string; chain: string[] }, opts: TaskOptions): Promise<TaskResult> {
  const key = await sha256Hex(`${opts.action}|${stableStringify(opts.input)}|${ctx.chain[0]}`);
  const ttl = opts.ttl ?? TTL_SECONDS[opts.action] ?? 0;

  if (ttl > 0) {
    const cached = await readCache(ctx.admin, ctx.userId, key);
    if (cached !== null && cached !== undefined) {
      return { data: cached, modelUsed: 'cache', fallbackTriggered: false, cached: true, remaining: await currentRemaining(ctx.admin, ctx.userId) };
    }
  }

  const usage = await consumeUsage(ctx.admin, ctx.userId);
  if (!usage.allowed) {
    throw new GatewayError('daily_limit', 'You reached today’s AI request limit. Try again tomorrow or use demo mode.', 429);
  }
  const remaining = Math.max(0, usage.limit - usage.used);

  let result = await callChain(ctx.chain, opts.system, opts.parts, opts.config);
  let data: Any;
  if (opts.parse) {
    const parseFn = opts.parse;
    try {
      data = parseFn(result.text);
    } catch (firstError: Any) {
      // One repair attempt for invalid JSON / invalid quiz shape.
      const repairText = opts.repairPrompt ? opts.repairPrompt(result.text) : result.text;
      const repairParts: Any[] = [{ text: repairText }];
      let repaired: { text: string; model: string; fallbackTriggered: boolean };
      try {
        repaired = await callChain(ctx.chain, opts.system, repairParts, opts.config);
        result = repaired;
        data = parseFn(repaired.text);
      } catch (secondError: Any) {
        if (secondError instanceof GatewayError && (secondError.code === 'invalid_json' || secondError.code === 'invalid_quiz')) throw secondError;
        if (firstError instanceof GatewayError) throw firstError;
        throw new GatewayError('invalid_json', 'The AI returned an invalid response. Please try again.', 502);
      }
    }
  } else if (opts.wrap) {
    data = opts.wrap(result.text);
  } else {
    data = result.text;
  }

  if (ttl > 0) await writeCache(ctx.admin, ctx.userId, key, opts.action, data, ttl);
  if (result.fallbackTriggered) await logFallback(ctx.admin, ctx.userId, result.model);

  return { data, modelUsed: result.model, fallbackTriggered: result.fallbackTriggered, cached: false, remaining };
}

// ---------------------------------------------------------------------
// Quiz
// ---------------------------------------------------------------------

function cleanText(value: Any, max = 4000): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

function validateAndNormalizeQuiz(raw: Any, count: number): { title: string; questions: Any[] } {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : { questions: raw };
  const list = Array.isArray(obj.questions) ? obj.questions : null;
  if (!list || !list.length) throw new GatewayError('invalid_quiz', 'The AI returned an invalid quiz. Please try again.', 502);

  const questions: Any[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    let type = QUIZ_TYPES.includes(item.type) ? item.type : 'mcq';
    const question = cleanText(item.question || item.prompt, 1200);
    if (question.length < 5) continue;
    const explanation = cleanText(item.explanation, 1200);
    let options = Array.isArray(item.options) ? Array.from(new Set(item.options.map((o: Any) => cleanText(o, 300)).filter(Boolean))) : [];
    let accepted = Array.isArray(item.acceptedAnswers)
      ? Array.from(new Set(item.acceptedAnswers.map((a: Any) => cleanText(a, 200)).filter(Boolean))).slice(0, 8)
      : [];
    let correct = typeof item.correctAnswer === 'string' || typeof item.correctAnswer === 'number' || typeof item.correctAnswer === 'boolean'
      ? cleanText(String(item.correctAnswer), 600)
      : '';

    if (type === 'mcq') {
      options = Array.from(new Set(options)).slice(0, 4);
      if (options.length < 2 || !correct) continue;
      let matched = options.find((o: string) => o.toLowerCase() === correct.toLowerCase());
      if (!matched) {
        // Allow a letter/index answer such as "A" or "1" when options exist.
        const idx = /^[a-d]$/i.test(correct) ? correct.toUpperCase().charCodeAt(0) - 65 : /^[1-4]$/.test(correct) ? Number(correct) - 1 : -1;
        if (idx >= 0 && idx < options.length) matched = options[idx];
      }
      if (!matched) continue;
      correct = matched;
      accepted = [];
    } else if (type === 'true_false') {
      const lower = correct.toLowerCase();
      if (['true', 't', 'yes', '1', 'صحيح', 'صح'].includes(lower)) correct = 'true';
      else if (['false', 'f', 'no', '0', 'خطأ', 'خطا', 'خطأ.'].includes(lower)) correct = 'false';
      else continue;
      options = ['True', 'False'];
      accepted = [];
    } else if (type === 'fill_blank') {
      if (!correct) continue;
      options = [];
      accepted = Array.from(new Set([correct, ...accepted])).slice(0, 6);
    } else {
      type = 'short_answer';
      if (!correct) continue;
      options = [];
      accepted = accepted.slice(0, 8);
    }

    questions.push({
      id: `q${questions.length + 1}`,
      type,
      question,
      options,
      correctAnswer: correct,
      explanation,
      acceptedAnswers: accepted,
    });
  }

  const minimum = Math.min(count, 5);
  if (questions.length < minimum) {
    throw new GatewayError('invalid_quiz', 'The AI returned an invalid quiz. Please try again.', 502);
  }
  return { title: cleanText(obj.title, 100), questions: questions.slice(0, count) };
}

function quizPrompt(input: Any, lang: 'en' | 'ar'): string {
  const types = input.types.join(', ');
  return [
    `Create a quiz with exactly ${input.count} questions in ${langName(lang)} from the study material below.`,
    `Difficulty: ${input.difficulty}. Allowed question types: ${types}.`,
    input.subjectTitle ? `Subject: ${input.subjectTitle}.` : '',
    input.topics ? `Topics to focus on: ${input.topics}.` : '',
    input.title ? `Suggested quiz title: ${input.title}.` : '',
    '',
    'Return ONLY a JSON object with this exact shape:',
    '{"title":"short title","questions":[{"id":"q1","type":"mcq","question":"...","options":["A","B","C","D"],"correctAnswer":"A","explanation":"...","acceptedAnswers":[]}]}',
    '',
    'Rules:',
    '- Use only the allowed question types. Use the exact type value: mcq, true_false, fill_blank, short_answer.',
    '- mcq: exactly 4 distinct options; correctAnswer must be one of the options, copied exactly.',
    '- true_false: options ["True","False"]; correctAnswer "true" or "false" (lowercase).',
    '- fill_blank: write ______ where the missing word goes; options []; correctAnswer is the missing word/phrase; acceptedAnswers lists accepted spelling variants.',
    '- short_answer: options []; correctAnswer is a complete model answer in 1 to 3 sentences; acceptedAnswers lists the key words the answer should contain.',
    '- When more than one type is allowed, mix the types across the quiz.',
    '- Every question must test a different idea from the material. Do not repeat questions.',
    '- Each explanation must justify the answer using only the material.',
    '- IDs must be q1, q2, ... in order. No markdown and no extra keys.',
    '',
    'STUDY MATERIAL:',
    input.material,
  ]
    .filter(Boolean)
    .join('\n');
}

// ---------------------------------------------------------------------
// Flashcards
// ---------------------------------------------------------------------

function validateCards(raw: Any, count: number): { cards: { front: string; back: string }[] } {
  const obj = Array.isArray(raw) ? { cards: raw } : raw;
  const list = obj && Array.isArray(obj.cards) ? obj.cards : null;
  if (!list || !list.length) throw new GatewayError('invalid_json', 'The AI returned invalid flashcards. Please try again.', 502);
  const cards = list
    .map((c: Any) => ({ front: cleanText(c?.front, 500), back: cleanText(c?.back, 1200) }))
    .filter((c: { front: string; back: string }) => c.front.length >= 3 && c.back.length >= 1)
    .slice(0, count);
  if (cards.length < Math.min(count, 3)) throw new GatewayError('invalid_json', 'The AI returned invalid flashcards. Please try again.', 502);
  return { cards };
}

function flashcardsPrompt(input: Any, lang: 'en' | 'ar'): string {
  return [
    `Create ${input.count} high-quality flashcards in ${langName(lang)} from the study material below.`,
    input.subjectTitle ? `Subject: ${input.subjectTitle}.` : '',
    '',
    'Return ONLY JSON with this exact shape:',
    '{"cards":[{"front":"question or prompt","back":"concise answer"}]}',
    '',
    'Rules:',
    '- Each card tests one fact, definition, process, or relationship from the material.',
    '- The front is a short question, a fill-in-the-blank sentence, or a true/false statement.',
    '- The back is the complete answer in 1 to 3 sentences (include why it is true or false for true/false cards).',
    '- Do not duplicate concepts. No markdown, no code fences, no extra keys.',
    '',
    'STUDY MATERIAL:',
    input.material,
  ]
    .filter(Boolean)
    .join('\n');
}

// ---------------------------------------------------------------------
// Tutor chat
// ---------------------------------------------------------------------

function tutorPrompt(input: Any, lang: 'en' | 'ar'): string {
  const historyLines = (input.history || [])
    .map((m: Any) => `${m.role === 'assistant' ? 'Tutor' : 'Student'}: ${m.content}`)
    .join('\n');
  return [
    `You are tutoring a student in ${langName(lang)}. You can also answer general questions on any topic when the student asks.`,
    input.subjectTitle ? `Subject: ${input.subjectTitle}.` : '',
    input.rollingSummary ? `Earlier conversation summary:\n${input.rollingSummary}` : '',
    input.context ? `Study context from the student’s notes and files:\n"""${input.context}"""` : 'No study context was provided for this subject yet. Answer general questions normally from your own knowledge.',
    historyLines ? `Recent conversation:\n${historyLines}` : '',
    `Student’s message: ${input.message}`,
    '',
    'Instructions:',
    `- Reply in ${langName(lang)} with clear Markdown (short headings, bullets, bold key terms when useful).
- You can discuss ANY topic the student asks about, not only this subject. For general questions (programming, general knowledge, daily life, explanations, etc.), answer directly and helpfully.
- Use the provided study context when it is relevant to the question. If it does not contain the answer for a question about the subject material, say that clearly, then give the best general explanation and state the assumption.
- For a "quiz me" request, ask exactly one question and wait for the student’s answer.
- For a "Socratic hint" request, give a hint and a guiding question without revealing the final answer.
- Keep the reply under about 250 words unless the student asks for a detailed explanation.
- End with one short follow-up question only when it helps learning.`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

// ---------------------------------------------------------------------
// Performance analysis
// ---------------------------------------------------------------------

function performancePrompt(input: Any, lang: 'en' | 'ar'): string {
  return [
    `Analyse this student’s quiz performance and return a study diagnosis in ${langName(lang)}.`,
    '',
    'Return ONLY JSON with this exact shape:',
    '{"readiness":0,"summary":"...","weakestConcepts":[{"topic":"...","subject":"...","reason":"..."}],"focusOrder":[{"order":1,"topic":"...","subject":"...","minutes":45,"reason":"..."}],"paceWarning":"","studyTip":"..."}',
    '',
    'Rules:',
    '- readiness is an integer from 0 to 100 estimating exam readiness from accuracy, practice volume, mistake backlog, and exam deadlines.',
    '- weakestConcepts lists up to 5 weak topics, highest priority first. Use the provided weak_topics first; if none exist, use the lowest-accuracy subject.',
    '- focusOrder lists up to 5 concrete study steps with minutes between 15 and 90.',
    '- paceWarning is a short sentence about the nearest exam within 14 days, or an empty string when there is no urgent deadline.',
    '- studyTip is one practical, evidence-based study tip.',
    '- summary is 2 to 3 sentences. Use only the metrics provided. No markdown and no extra keys.',
    '',
    'METRICS:',
    JSON.stringify(input.metrics),
    '',
    'EXAM DEADLINES:',
    JSON.stringify(input.exam_deadlines || []),
  ]
    .filter(Boolean)
    .join('\n');
}

function validateAnalysis(raw: Any): Any {
  if (!raw || typeof raw !== 'object') throw new Error('Analysis is not an object');
  if (typeof raw.readiness !== 'number' || !Number.isFinite(raw.readiness)) throw new Error('readiness missing');
  if (!Array.isArray(raw.weakestConcepts)) throw new Error('weakestConcepts missing');
  const weakestConcepts = raw.weakestConcepts
    .filter((c: Any) => c && typeof c === 'object')
    .slice(0, 5)
    .map((c: Any) => ({ topic: cleanText(c.topic, 180), subject: cleanText(c.subject, 120), reason: cleanText(c.reason, 300) }))
    .filter((c: Any) => c.topic);
  const focusOrder = (Array.isArray(raw.focusOrder) ? raw.focusOrder : [])
    .filter((f: Any) => f && typeof f === 'object')
    .slice(0, 5)
    .map((f: Any, i: number) => ({
      order: Number.isFinite(Number(f.order)) ? Number(f.order) : i + 1,
      topic: cleanText(f.topic, 180),
      subject: cleanText(f.subject, 120),
      minutes: clamp(Number(f.minutes) || 30, 15, 90),
      reason: cleanText(f.reason, 300),
    }))
    .filter((f: Any) => f.topic);
  return {
    readiness: Math.round(clamp(raw.readiness, 0, 100)),
    summary: cleanText(raw.summary, 900),
    weakestConcepts,
    focusOrder,
    paceWarning: cleanText(raw.paceWarning, 400),
    studyTip: cleanText(raw.studyTip, 400),
  };
}

// ---------------------------------------------------------------------
// Weekly schedule
// ---------------------------------------------------------------------

function schedulePrompt(input: Any, lang: 'en' | 'ar'): string {
  const calendar = input.calendar.map((d: Any) => `${d.date} (${d.dayKey})`).join(', ');
  return [
    `Build a realistic 7-day study schedule in ${langName(lang)}.`,
    `Week starts on ${input.week_start}. The 7 dates are: ${calendar}.`,
    `Available study days (weekday keys): ${input.days.join(', ')}.`,
    `Daily study hours: ${input.daily_hours}. Session length: ${input.session_length} minutes. Breaks: 10 minutes.`,
    `Subjects (id | title | priority | exam_date | progress): ${JSON.stringify(input.subjects)}`,
    `Weak areas to repair first: ${JSON.stringify(input.weak_areas)}`,
    `Exam deadlines: ${JSON.stringify(input.exam_deadlines)}`,
    '',
    'Return ONLY JSON with this exact shape:',
    '{"weekStart":"YYYY-MM-DD","days":[{"date":"YYYY-MM-DD","blocks":[{"id":"unique-id","subjectId":"subject id or null","subjectTitle":"...","topic":"...","start":"16:00","end":"16:45","minutes":45,"type":"study"}]}],"tips":["...","...","..."]}',
    '',
    'Rules:',
    '- Include all 7 dates in order. Days that are not study days must have blocks: [].',
    '- On each study day, create at least one study block. Number of study blocks = max(1, floor((daily_hours * 60 + 10) / (session_length + 10))), capped at 8, unless daily_hours is less than session_length/60 (then 1 block with the daily hours in minutes).',
    '- Study blocks have type "study"; add a 10-minute "break" block between study blocks (type "break", subjectId null, subjectTitle in the target language).',
    '- All blocks must fit between 08:00 and 22:00, must not overlap, and start/end must be 24-hour HH:MM with end = start + minutes.',
    '- Subject IDs must come from the provided subjects list. Use subjectId null only for breaks.',
    '- Rotate subjects. Give more sessions to high priority subjects, subjects with earlier exams, lower progress, and weak areas. Include the weakest topics in the topic field when available.',
    '- Give the first block on the nearest exam subject or the weakest subject.',
    '- Topic, subjectTitle, and tips must be written in the target language. JSON keys must stay in English.',
    '- Block ids must be unique strings. tips has 2 to 4 short practical tips.',
    '- No markdown and no extra keys.',
  ].join('\n');
}

function validateSchedule(raw: Any, input: Any): Any {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.days) || !raw.days.length) throw new Error('Schedule days missing');
  let studyBlocks = 0;
  for (const day of raw.days) {
    if (!day || typeof day !== 'object' || !Array.isArray(day.blocks)) throw new Error('Schedule blocks missing');
    for (const b of day.blocks) {
      if (b && b.type !== 'break') studyBlocks += 1;
    }
  }
  if (!studyBlocks) throw new Error('Schedule has no study blocks');
  return {
    weekStart: isISODate(raw.weekStart) ? raw.weekStart : input.week_start,
    days: raw.days,
    tips: Array.isArray(raw.tips) ? raw.tips.map((t: Any) => cleanText(t, 220)).filter(Boolean).slice(0, 4) : [],
  };
}

// ---------------------------------------------------------------------
// Notes summary
// ---------------------------------------------------------------------

function summaryPrompt(input: Any, lang: 'en' | 'ar'): string {
  return [
    `Summarise these study notes in ${langName(lang)}.`,
    input.title ? `Note title: ${input.title}.` : '',
    '',
    'Return ONLY JSON with this exact shape:',
    '{"summary":"markdown summary","keyPoints":["point 1","point 2"]}',
    '',
    'Rules:',
    '- summary starts with a short 1 to 2 sentence overview, then 3 to 6 bullet points with the most exam-relevant facts. Use Markdown (**bold** key terms).',
    '- keyPoints lists up to 6 short standalone facts for quick review.',
    '- Keep summary under 220 words. Use only facts from the notes; do not add outside information.',
    '- Write in the target language. JSON keys stay in English. No extra keys.',
    '',
    'NOTES:',
    input.content,
  ]
    .filter(Boolean)
    .join('\n');
}

function validateSummary(raw: Any): Any {
  if (!raw || typeof raw !== 'object') throw new Error('Summary is not an object');
  const summary = typeof raw.summary === 'string' ? raw.summary.trim() : '';
  if (summary.length < 8) throw new Error('Summary missing');
  const keyPoints = Array.isArray(raw.keyPoints)
    ? raw.keyPoints.map((p: Any) => cleanText(p, 300)).filter(Boolean).slice(0, 8)
    : [];
  return { summary: summary.slice(0, 5000), keyPoints };
}

// ---------------------------------------------------------------------
// Transcription + OCR
// ---------------------------------------------------------------------

function audioPrompt(lang: 'en' | 'ar'): string {
  return [
    'Transcribe this audio recording verbatim in its original language. Do not translate the transcript.',
    `If the recording uses more than one language, keep each part in its original language. Then write a short summary in ${langName(lang)} with 2 to 4 bullet points.`,
    'Return ONLY JSON with this exact shape: {"transcript":"verbatim transcript","summary":"- bullet\\n- bullet"}',
    'If the audio is silent or unintelligible, return {"transcript":"","summary":""}. Do not add commentary.',
  ].join('\n');
}

function validateAudio(raw: Any, fallbackText: string): Any {
  try {
    const parsed = extractJson(raw);
    if (parsed && typeof parsed === 'object' && typeof parsed.transcript === 'string') {
      const transcript = parsed.transcript.trim();
      const summary = typeof parsed.summary === 'string' ? parsed.summary.trim() : '';
      return { transcript, summary, text: transcript };
    }
  } catch {
    /* fall through to raw transcript */
  }
  const rawText = String(raw || '').trim();
  return { transcript: rawText, summary: '', text: rawText };
}

// ---------------------------------------------------------------------
// Site-wide assistant: workspace snapshot + allow-listed actions (Zod)
// ---------------------------------------------------------------------

function clip(value: Any, max = 400): string {
  const s = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

async function loadAssistantWorkspace(admin: Any, userId: string): Promise<Any> {
  const today = new Date().toISOString().slice(0, 10);
  try {
    const [profileRes, subjectsRes, notesRes, filesRes, quizzesRes, attemptsRes, mistakesRes, cardsRes, scheduleRes] = await Promise.all([
      admin.from('profiles').select('*').eq('id', userId).maybeSingle(),
      admin.from('subjects').select('*').eq('user_id', userId).order('updated_at', { ascending: false }).limit(40),
      admin.from('notes').select('*').eq('user_id', userId).order('updated_at', { ascending: false }).limit(80),
      admin.from('files').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(50),
      admin.from('quizzes').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(40),
      admin.from('quiz_attempts').select('*').eq('user_id', userId).order('completed_at', { ascending: false }).limit(25),
      admin.from('mistakes').select('*').eq('user_id', userId).order('last_wrong_at', { ascending: false }).limit(50),
      admin.from('flashcards').select('*').eq('user_id', userId).order('due_date', { ascending: true }).limit(80),
      admin.from('study_schedules').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(1),
    ]);
    const p: Any = profileRes.data || {};
    const subjects = subjectsRes.data || [];
    const notes = notesRes.data || [];
    const files = filesRes.data || [];
    const quizzes = quizzesRes.data || [];
    const attempts = attemptsRes.data || [];
    const mistakes = mistakesRes.data || [];
    const cards = cardsRes.data || [];
    const scheduleRow = (scheduleRes.data || [])[0] || null;
    return {
      today,
      profile: {
        id: userId,
        full_name: p.full_name || '',
        language: p.language || 'en',
        theme: p.theme || 'light',
        theme_palette: p.theme_palette || 'monochrome',
        color_mode: p.color_mode || 'light',
        ai_model_preference: p.ai_model_preference || 'auto',
        xp: Number(p.xp) || 0,
        level: Number(p.level) || 1,
        streak: Number(p.streak) || 0,
        longest_streak: Number(p.longest_streak) || 0,
        last_study_date: p.last_study_date || null,
        freeze_tokens: Number(p.freeze_tokens) || 0,
        daily_goal_minutes: Number(p.daily_goal_minutes) || 30,
        exam_deadlines: Array.isArray(p.exam_deadlines) ? p.exam_deadlines.slice(0, 12) : [],
        storage_used_bytes: Number(p.storage_used_bytes) || 0,
        storage_cap_bytes: Number(p.storage_cap_bytes) || 0,
      },
      subjects: subjects.map((s: Any) => ({
        id: s.id, title: s.title, description: clip(s.description, 400), icon: s.icon,
        exam_date: s.exam_date, priority: s.priority, progress: s.progress, archived: Boolean(s.archived),
      })),
      notes: notes.map((n: Any) => ({
        id: n.id, subject_id: n.subject_id, type: n.type, title: n.title,
        content: clip(n.content, 700), transcript: clip(n.transcript, 450), summary: clip(n.summary, 350),
        has_audio: Boolean(n.storage_path), size_bytes: Number(n.size_bytes) || 0, updated_at: n.updated_at,
      })),
      files: files.map((f: Any) => ({
        id: f.id, subject_id: f.subject_id, name: f.name, mime_type: f.mime_type,
        page_count: f.page_count, page_range: f.page_range, extracted_text: clip(f.extracted_text, 450),
        has_raw: Boolean(f.storage_path), size_bytes: Number(f.size_bytes) || 0,
      })),
      quizzes: quizzes.map((q: Any) => ({
        id: q.id, subject_id: q.subject_id, title: q.title, difficulty: q.difficulty, mode: q.mode,
        source_type: q.source_type, source_label: q.source_label,
        questionCount: Array.isArray(q.questions) ? q.questions.length : 0,
        questions: Array.isArray(q.questions) ? q.questions.slice(0, 6).map((x: Any) => clip(x?.question, 160)) : [],
        created_at: q.created_at,
      })),
      attempts: attempts.map((a: Any) => ({
        id: a.id, quiz_id: a.quiz_id, subject_id: a.subject_id, score: a.score, total: a.total,
        duration_seconds: a.duration_seconds, completed_at: a.completed_at,
      })),
      mistakes: mistakes.map((m: Any) => ({
        id: m.id, subject_id: m.subject_id, question: clip(m.question?.question, 200), type: m.question?.type,
        correctAnswer: clip(m.question?.correctAnswer, 140), wrong_count: m.wrong_count,
        resolved: Boolean(m.resolved), last_wrong_at: m.last_wrong_at,
      })),
      flashcards: cards.map((c: Any) => ({
        id: c.id, subject_id: c.subject_id, front: clip(c.front, 200), back: clip(c.back, 300),
        due_date: c.due_date, repetitions: c.repetitions, interval_days: c.interval_days,
      })),
      schedule: scheduleRow
        ? {
            id: scheduleRow.id,
            week_start: scheduleRow.week_start,
            inputs: scheduleRow.inputs || {},
            tips: Array.isArray(scheduleRow.schedule?.tips) ? scheduleRow.schedule.tips.slice(0, 6) : [],
            days: Array.isArray(scheduleRow.schedule?.days)
              ? scheduleRow.schedule.days.map((d: Any) => ({
                  date: d?.date,
                  blocks: Array.isArray(d?.blocks)
                    ? d.blocks.map((b: Any) => ({
                        id: b.id, subjectId: b.subjectId || null, subjectTitle: b.subjectTitle || '',
                        topic: b.topic || '', start: b.start, end: b.end, minutes: b.minutes,
                        type: b.type, done: Boolean(b.done),
                      }))
                    : [],
                }))
              : [],
          }
        : null,
      storage: {
        audio_with_transcript: notes.filter((n: Any) => n.type === 'voice' && n.storage_path && clip(n.transcript, 1)).length,
        raw_files_with_text: files.filter((f: Any) => f.storage_path && clip(f.extracted_text, 1)).length,
      },
    };
  } catch (error) {
    console.error('assistant workspace load failed:', error?.message || error);
    return { today, profile: null, subjects: [], notes: [], files: [], quizzes: [], attempts: [], mistakes: [], flashcards: [], schedule: null, storage: null };
  }
}

const PALETTES = ['monochrome', 'purple', 'blue', 'orange'] as const;
const COLOR_MODES = ['light', 'dark', 'system'] as const;
const aDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const aTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const aId = z.string().trim().min(1).max(180);
const aSubjectFields = {
  title: z.string().trim().min(1).max(120),
  description: z.string().max(2000),
  icon: z.string().trim().max(40),
  exam_date: z.union([aDate, z.literal('')]),
  priority: z.enum(['low', 'medium', 'high']),
  progress: z.number().int().min(0).max(100),
  archived: z.boolean(),
};
const aNoteFields = {
  title: z.string().trim().max(160),
  content: z.string().max(20000),
  transcript: z.string().max(20000),
  summary: z.string().max(4000),
};
const patchOf = (obj: Record<string, Any>) =>
  z.object(obj).partial().refine((value) => Object.keys(value || {}).length > 0);

const ASSISTANT_ACTION_SCHEMAS: Record<string, Any> = {
  create_subject: z.object({
    title: z.string().trim().min(1).max(120),
    description: z.string().max(2000).optional(),
    icon: z.string().trim().max(40).optional(),
    exam_date: z.union([aDate, z.literal('')]).optional(),
    priority: z.enum(['low', 'medium', 'high']).optional(),
    progress: z.number().int().min(0).max(100).optional(),
  }),
  update_subject: z.object({ id: aId, patch: patchOf(aSubjectFields) }),
  delete_subject: z.object({ id: aId }),
  create_note: z.object({
    subject_id: aId,
    type: z.enum(['written', 'voice']).optional(),
    title: z.string().trim().max(160).optional(),
    content: z.string().max(20000).optional(),
    transcript: z.string().max(20000).optional(),
    summary: z.string().max(4000).optional(),
  }).refine((p: Any) => Boolean((p.content || '').trim() || (p.transcript || '').trim() || (p.summary || '').trim())),
  update_note: z.object({ id: aId, patch: patchOf(aNoteFields) }),
  delete_note: z.object({ id: aId }),
  create_study_block: z.object({
    subject_id: aId.nullable().optional(),
    subject_title: z.string().trim().max(160).optional(),
    date: aDate,
    start: aTime,
    end: aTime,
    topic: z.string().trim().min(1).max(180),
  }).refine((p: Any) => p.end > p.start),
  reschedule_study_block: z.object({
    block_id: aId,
    new_date: aDate,
    new_start: aTime,
    new_end: aTime,
    new_topic: z.string().trim().max(180).optional(),
    subject_id: aId.nullable().optional(),
    subject_title: z.string().trim().max(160).optional(),
  }).refine((p: Any) => p.new_end > p.new_start),
  generate_quiz: z.object({
    subject_id: aId,
    title: z.string().trim().max(120).optional(),
    difficulty: z.enum(['easy', 'medium', 'hard', 'mixed']).optional(),
    mode: z.enum(['practice', 'exam']).optional(),
    count: z.number().int().min(3).max(15).optional(),
  }),
  generate_flashcards: z.object({
    subject_id: aId,
    title: z.string().trim().max(120).optional(),
    count: z.number().int().min(3).max(20).optional(),
  }),
  change_appearance: z.object({
    palette: z.enum(PALETTES).optional(),
    color_mode: z.enum(COLOR_MODES).optional(),
    language: z.enum(['en', 'ar']).optional(),
  }).refine((p: Any) => Boolean(p.palette || p.color_mode || p.language)),
  purchase_freeze: z.object({}).strict(),
  storage_cleanup: z.object({ scope: z.enum(['audio', 'pdfs', 'all']) }),
};

function validateAssistant(raw: Any, workspace: Any): { reply: string; actions: Any[] } {
  const outer = z.object({
    reply: z.string().trim().min(1).max(16000),
    actions: z.array(z.unknown()).max(8).optional().default([]),
  });
  const base = outer.parse(raw);
  const subjectIds = new Set<string>((workspace.subjects || []).map((s: Any) => s.id));
  const noteIds = new Set<string>((workspace.notes || []).map((n: Any) => n.id));
  const blockIds = new Set<string>();
  for (const day of workspace.schedule?.days || []) {
    for (const block of day?.blocks || []) if (block?.id) blockIds.add(block.id);
  }

  const actions: Any[] = [];
  for (const item of base.actions) {
    if (!item || typeof item !== 'object') continue;
    const type = typeof (item as Any).type === 'string' ? (item as Any).type : '';
    const schema = ASSISTANT_ACTION_SCHEMAS[type];
    if (!schema) continue;
    const parsed = schema.safeParse((item as Any).payload ?? {});
    if (!parsed.success) continue;
    const payload: Any = parsed.data;

    if (type === 'update_subject' || type === 'delete_subject') {
      if (!subjectIds.has(payload.id)) continue;
    }
    if (type === 'update_note' || type === 'delete_note') {
      if (!noteIds.has(payload.id)) continue;
    }
    if (type === 'create_note' || type === 'generate_quiz' || type === 'generate_flashcards') {
      if (!subjectIds.has(payload.subject_id)) continue;
    }
    if (type === 'create_study_block' && payload.subject_id && !subjectIds.has(payload.subject_id)) continue;
    if (type === 'reschedule_study_block') {
      if (!blockIds.has(payload.block_id)) continue;
      if (payload.subject_id && !subjectIds.has(payload.subject_id)) continue;
    }
    const summary = clip((item as Any).summary, 300) || type;
    actions.push({ type, summary, payload });
    if (actions.length >= 5) break;
  }
  return { reply: base.reply.trim(), actions };
}

function assistantPrompt(input: Any, lang: 'en' | 'ar'): string {
  const ws = input.workspace || {};
  const historyLines = (input.history || [])
    .map((m: Any) => `${m.role === 'assistant' ? 'Assistant' : 'User'}: ${String(m.content || '').slice(0, 1200)}`)
    .join('\n');
  return [
    `You are the site-wide MonoStudy AI Assistant. Reply in ${langName(lang)} with clear Markdown.`,
    'You can answer questions about ANY topic: general knowledge, programming, science, daily life, writing help, explanations, brainstorming, or anything else the user asks. For general questions, answer directly and helpfully from your own knowledge; do not refuse because the topic is not about studying.',
    'You also have full READ access to the workspace JSON below: profile (XP, level, streak, freeze tokens, goal, exam deadlines, storage usage, dialect settings), subjects, notes, files, quizzes, attempts, mistakes, flashcards, schedule blocks, and appearance/language settings.',
    'When the user asks about their data, studies, progress, schedule, storage, or how to use the app, use the workspace facts. If workspace data is missing, say so. When the user asks about their notes, files, or subjects, use the workspace content to answer.',
    '',
    'SAFE ACTIONS: You may propose in-app changes ONLY from this allow-list. Never propose raw SQL, database queries, shell commands, file-system access, or source-code edits. Always put each change in the actions array and let the app show a Confirm / Cancel card. In reply text, say that you prepared a confirmation card; do not claim the change is already done.',
    'Allowed action types and payload fields (exact keys):',
    '- create_subject: {"title":"...","description":"...","icon":"BookOpen","exam_date":"YYYY-MM-DD or empty string","priority":"low|medium|high","progress":0-100}',
    '- update_subject: {"id":"subject id","patch":{any of title,description,icon,exam_date,priority,progress,archived}}',
    '- delete_subject: {"id":"subject id"}',
    '- create_note: {"subject_id":"subject id","type":"written|voice","title":"...","content":"markdown","transcript":"","summary":""}',
    '- update_note: {"id":"note id","patch":{any of title,content,transcript,summary}}',
    '- delete_note: {"id":"note id"}',
    '- create_study_block: {"subject_id":"subject id or null","subject_title":"...","date":"YYYY-MM-DD","start":"HH:MM","end":"HH:MM","topic":"..."}',
    '- reschedule_study_block: {"block_id":"schedule block id","new_date":"YYYY-MM-DD","new_start":"HH:MM","new_end":"HH:MM","new_topic":"..."}',
    '- generate_quiz: {"subject_id":"subject id","title":"...","difficulty":"easy|medium|hard|mixed","mode":"practice|exam","count":3-15}',
    '- generate_flashcards: {"subject_id":"subject id","title":"...","count":3-20}',
    '- change_appearance: {"palette":"monochrome|purple|blue|orange","color_mode":"light|dark|system","language":"en|ar"} (send only the keys to change)',
    '- purchase_freeze: {} (costs 150 XP; max 3 tokens)',
    '- storage_cleanup: {"scope":"audio|pdfs|all"} (deletes raw audio/files that already have transcripts/extracted text)',
    'Rules:',
    '- Use IDs exactly as they appear in the workspace JSON. Never invent an ID.',
    '- Propose a delete or cleanup only when the user clearly asks for it. Prefer update over delete.',
    '- Max 5 actions. If no change is needed, return actions: [].',
    '- Each action needs a short "summary" string for the confirmation card.',
    '',
    'Return ONLY a JSON object with this exact shape (no code fences, no extra keys):',
    '{"reply":"Markdown reply","actions":[{"type":"create_subject","summary":"Create subject Physics","payload":{"title":"Physics"}}]}',
    '',
    `Today is ${ws.today || new Date().toISOString().slice(0, 10)}.`,
    'WORKSPACE JSON:',
    JSON.stringify(ws),
    historyLines ? `CONVERSATION SO FAR:\n${historyLines}` : '',
    `USER MESSAGE: ${input.message}`,
  ]
    .filter(Boolean)
    .join('\n');
}

// ---------------------------------------------------------------------
// Request preparation per action
// ---------------------------------------------------------------------

function prepare(body: Any, lang: 'en' | 'ar'): {
  action: string;
  input: Any;
  system: string;
  parts: Any[];
  config: Record<string, Any>;
  parse?: (text: string) => Any;
  wrap?: (text: string) => Any;
  repairPrompt?: (previousText: string) => string;
} {
  const action = String(body.action || '');

  if (action === 'generate_quiz') {
    const material = str(body.content, 20_000);
    const topics = str(body.topics, 500);
    if (material.length < 5 && topics.length < 3) throw new GatewayError('invalid_input', 'Add study content or topics before generating a quiz.', 400);
    const count = clamp(Math.round(Number(body.count) || 10), 5, 30);
    const difficulty = DIFFICULTIES.includes(body.difficulty) ? body.difficulty : 'mixed';
    const requestedTypes = Array.isArray(body.types) ? body.types.filter((t: Any) => QUIZ_TYPES.includes(t)) : [];
    const types = requestedTypes.length ? Array.from(new Set(requestedTypes)) : QUIZ_TYPES;
    const input = {
      material: material || topics,
      topics,
      count,
      difficulty,
      types,
      title: str(body.title, 100),
      subjectTitle: str(body.subject_title, 120),
    };
    const prompt = quizPrompt(input, lang);
    return {
      action,
      input,
      system: `${languageSystem(lang)} You create accurate quizzes and always return valid JSON.`,
      parts: [{ text: prompt }],
      config: { temperature: 0.6, maxOutputTokens: 8192, responseMimeType: 'application/json' },
      parse: (text) => validateAndNormalizeQuiz(extractJson(text), input.count),
      repairPrompt: (prev) =>
        `${prompt}\n\nYour previous output could not be used:\n"""${prev.slice(0, 6000)}"""\n\nReturn ONLY valid JSON with the exact required shape ({"title":"...","questions":[...]}), with ${input.count} valid questions and no markdown or commentary.`,
    };
  }

  if (action === 'generate_flashcards') {
    const material = str(body.content, 20_000);
    if (material.length < 5) throw new GatewayError('invalid_input', 'Add study content before generating flashcards.', 400);
    const count = clamp(Math.round(Number(body.count) || 10), 3, 30);
    const input = { material, count, subjectTitle: str(body.subject_title, 120) };
    const prompt = flashcardsPrompt(input, lang);
    return {
      action,
      input,
      system: `${languageSystem(lang)} You create concise flashcards and always return valid JSON.`,
      parts: [{ text: prompt }],
      config: { temperature: 0.6, maxOutputTokens: 6144, responseMimeType: 'application/json' },
      parse: (text) => validateCards(extractJson(text), input.count),
      repairPrompt: (prev) =>
        `${prompt}\n\nYour previous output could not be used:\n"""${prev.slice(0, 6000)}"""\n\nReturn ONLY valid JSON with the exact shape {"cards":[{"front":"...","back":"..."}]} and ${input.count} cards. No markdown or commentary.`,
    };
  }

  if (action === 'chat_tutor') {
    const message = str(body.message, 4000);
    if (!message) throw new GatewayError('invalid_input', 'Type a message before sending.', 400);
    const context = str(body.context, 16_000);
    const rollingSummary = str(body.rolling_summary, 4000);
    const subjectTitle = str(body.subject_title, 120);
    const history = (Array.isArray(body.history) ? body.history : [])
      .filter((m: Any) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
      .slice(-12)
      .map((m: Any) => ({ role: m.role, content: m.content.trim().slice(0, 1500) }))
      .filter((m: Any) => m.content);
    const input: Any = { message, context, rollingSummary, subjectTitle, history };
    // Cache key includes the message + context + history; two identical questions get the same answer.
    const cacheInput = { message, context, rollingSummary, subjectTitle, history: history.map((m: Any) => `${m.role}:${m.content}`) };
    const prompt = tutorPrompt(input, lang);
    return {
      action,
      input: cacheInput,
      system: `${languageSystem(lang)} You are a patient tutor. Use Markdown.`,
      parts: [{ text: prompt }],
      config: { temperature: 0.7, maxOutputTokens: 2048 },
      wrap: (text) => ({ reply: text.trim() }),
    };
  }

  if (action === 'analyze_performance') {
    if (!body.metrics || typeof body.metrics !== 'object' || Array.isArray(body.metrics)) {
      throw new GatewayError('invalid_input', 'Performance metrics are missing.', 400);
    }
    const examDeadlines = (Array.isArray(body.exam_deadlines) ? body.exam_deadlines : [])
      .filter((d: Any) => d && typeof d === 'object')
      .slice(0, 12)
      .map((d: Any) => ({ title: cleanText(d.title, 100), date: isISODate(d.date) ? d.date : '' }));
    const m: Any = body.metrics;
    // Keep the prompt small and the cache key stable even after many attempts.
    const metrics = {
      totals: m.totals && typeof m.totals === 'object' ? m.totals : {},
      subjects: Array.isArray(m.subjects) ? m.subjects.slice(0, 30) : [],
      weak_topics: Array.isArray(m.weak_topics) ? m.weak_topics.slice(0, 15) : [],
      mastered_topics: Array.isArray(m.mastered_topics) ? m.mastered_topics.slice(0, 15) : [],
      trend: Array.isArray(m.trend) ? m.trend.slice(-30) : [],
    };
    const input = { metrics, exam_deadlines: examDeadlines };
    const prompt = performancePrompt(input, lang);
    return {
      action,
      input,
      system: `${languageSystem(lang)} You analyse learning data carefully and always return valid JSON.`,
      parts: [{ text: prompt }],
      config: { temperature: 0.3, maxOutputTokens: 3072, responseMimeType: 'application/json' },
      parse: (text) => validateAnalysis(extractJson(text)),
      repairPrompt: (prev) =>
        `${prompt}\n\nYour previous output could not be used:\n"""${prev.slice(0, 6000)}"""\n\nReturn ONLY valid JSON with keys readiness (number), summary, weakestConcepts (array), focusOrder (array), paceWarning, studyTip. No markdown or commentary.`,
    };
  }

  if (action === 'generate_schedule') {
    const rawInputs = body.inputs && typeof body.inputs === 'object' ? body.inputs : {};
    const weekStart = isISODate(rawInputs.week_start)
      ? rawInputs.week_start
      : isISODate(rawInputs.start_date)
        ? addDaysISO(rawInputs.start_date, -((new Date(`${rawInputs.start_date}T00:00:00Z`).getUTCDay() + 6) % 7))
        : new Date().toISOString().slice(0, 10);
    const rawDays = Array.isArray(rawInputs.days) ? rawInputs.days.filter((d: Any) => DAY_KEYS.includes(d)) : [];
    const days = rawDays.length ? Array.from(new Set(rawDays)) : ['mon', 'tue', 'wed', 'thu', 'sat', 'sun'];
    const dailyHours = clamp(Number(rawInputs.daily_hours) || 2, 1, 12);
    const sessionLength = clamp(Number(rawInputs.session_length) || 45, 15, 120);
    const subjects = (Array.isArray(body.subjects) ? body.subjects : [])
      .filter((s: Any) => s && typeof s === 'object')
      .slice(0, 20)
      .map((s: Any) => ({
        id: str(s.id, 80) || null,
        title: cleanText(s.title, 120),
        priority: ['low', 'medium', 'high'].includes(s.priority) ? s.priority : 'medium',
        exam_date: isISODate(s.exam_date) ? s.exam_date : '',
        progress: clamp(Math.round(Number(s.progress) || 0), 0, 100),
      }))
      .filter((s: Any) => s.id && s.title);
    if (!subjects.length) throw new GatewayError('invalid_input', 'Add at least one active subject before generating a schedule.', 400);
    const weakAreas = (Array.isArray(body.weak_areas) ? body.weak_areas : [])
      .filter((w: Any) => w && typeof w === 'object')
      .slice(0, 12)
      .map((w: Any) => ({
        subjectId: str(w.subjectId || w.subject_id, 80) || null,
        topic: cleanText(w.topic, 180),
        wrong_count: Math.max(0, Math.round(Number(w.wrong_count) || 0)),
      }));
    const examDeadlines = (Array.isArray(body.exam_deadlines) ? body.exam_deadlines : [])
      .filter((d: Any) => d && typeof d === 'object')
      .slice(0, 12)
      .map((d: Any) => ({ title: cleanText(d.title, 100), date: isISODate(d.date) ? d.date : '' }));
    const calendar = Array.from({ length: 7 }, (_, i) => {
      const date = addDaysISO(weekStart, i);
      const dayKey = DAY_KEYS[new Date(`${date}T00:00:00Z`).getUTCDay()];
      return { date, dayKey, study: days.includes(dayKey) };
    });
    const input = {
      week_start: weekStart,
      days,
      daily_hours: dailyHours,
      session_length: sessionLength,
      subjects,
      weak_areas: weakAreas,
      exam_deadlines: examDeadlines,
      calendar,
    };
    const prompt = schedulePrompt(input, lang);
    return {
      action,
      input,
      system: `${languageSystem(lang)} You build realistic weekly study schedules and always return valid JSON.`,
      parts: [{ text: prompt }],
      config: { temperature: 0.4, maxOutputTokens: 8192, responseMimeType: 'application/json' },
      parse: (text) => validateSchedule(extractJson(text), input),
      repairPrompt: (prev) =>
        `${prompt}\n\nYour previous output could not be used:\n"""${prev.slice(0, 6000)}"""\n\nReturn ONLY valid JSON with weekStart, days (7 objects with date and blocks arrays), and tips. No markdown or commentary.`,
    };
  }

  if (action === 'summarize_notes') {
    const content = str(body.content, 20_000);
    if (content.length < 20) throw new GatewayError('invalid_input', 'Add more text to summarise.', 400);
    const input = { content, title: str(body.title, 140) };
    const prompt = summaryPrompt(input, lang);
    return {
      action,
      input,
      system: `${languageSystem(lang)} You write faithful study summaries and always return valid JSON.`,
      parts: [{ text: prompt }],
      config: { temperature: 0.3, maxOutputTokens: 3072, responseMimeType: 'application/json' },
      parse: (text) => validateSummary(extractJson(text)),
      repairPrompt: (prev) =>
        `${prompt}\n\nYour previous output could not be used:\n"""${prev.slice(0, 6000)}"""\n\nReturn ONLY valid JSON with keys summary (markdown string) and keyPoints (array of strings). No markdown fence or commentary.`,
    };
  }

  if (action === 'transcribe_or_ocr') {
    const kind = body.kind === 'audio' ? 'audio' : 'image';
    const mode = body.mode === 'explain' ? 'explain' : 'ocr';
    if (kind === 'audio') {
      const audio = typeof body.audio_base64 === 'string' ? body.audio_base64.trim() : '';
      if (audio.length < 100) throw new GatewayError('invalid_input', 'The audio recording is empty.', 400);
      if (audio.length > 7_500_000) throw new GatewayError('file_too_large', 'The audio is too large. Keep recordings under 5 minutes.', 413);
      const mime = (str(body.mime_type, 80) || 'audio/webm').split(';')[0].trim().toLowerCase();
      if (!mime.startsWith('audio/')) throw new GatewayError('invalid_input', 'Unsupported audio format.', 400);
      const duration = clamp(Number(body.duration_sec) || 0, 0, 600);
      const input = { kind, mime, duration, audio };
      const prompt = audioPrompt(lang);
      return {
        action,
        input,
        system: `You are a precise transcription engine. You always return valid JSON. Summaries are written in ${langName(lang)}.`,
        parts: [{ inline_data: { mime_type: mime, data: audio } }, { text: prompt }],
        config: { temperature: 0.2, maxOutputTokens: 4096, responseMimeType: 'application/json' },
        // For audio, a non-JSON reply is still useful: use it as the transcript.
        parse: (text) => validateAudio(text, text),
      };
    }

    const image = typeof body.image_base64 === 'string' ? body.image_base64.trim() : '';
    if (image.length < 100) throw new GatewayError('invalid_input', 'The image is empty.', 400);
    if (image.length > 8_000_000) throw new GatewayError('file_too_large', 'The image is too large. Use a smaller image.', 413);
    const mime = (str(body.mime_type, 80) || 'image/webp').split(';')[0].trim().toLowerCase();
    if (!['image/webp', 'image/jpeg', 'image/png', 'image/gif'].includes(mime)) throw new GatewayError('invalid_input', 'Unsupported image format.', 400);
    const caption = str(body.caption, 500);
    const input = { kind, mode, mime, caption, image };
    const prompt =
      mode === 'explain'
        ? [
            `Explain this diagram or handwritten study image in ${langName(lang)}.`,
            caption ? `Student caption: ${caption}` : '',
            'Use short Markdown sections: what it shows, the key ideas or steps, and one memory tip. If text or labels are visible, include the key terms exactly as written. Do not invent labels that are not visible.',
            'Return plain Markdown text only.',
          ]
            .filter(Boolean)
            .join('\n\n')
        : [
            'Extract all readable text from this image exactly as written. Preserve headings, lists, tables (as Markdown), and line breaks. Keep the original language of the text.',
            'If the image has no readable text, reply with: [No readable text found]',
            'Return only the extracted text. Do not add commentary.',
          ].join('\n');
    return {
      action,
      input,
      system: `${languageSystem(lang)} You extract and explain study images accurately.`,
      parts: [{ inline_data: { mime_type: mime, data: image } }, { text: prompt }],
      config: { temperature: mode === 'explain' ? 0.4 : 0.1, maxOutputTokens: 4096 },
      wrap: (text) => ({ text: text.trim() }),
    };
  }

  if (action === 'assistant_chat') {
    const message = str(body.message, 4000);
    if (message.length < 1) throw new GatewayError('invalid_input', 'Type a message first.', 400);
    const history = (Array.isArray(body.history) ? body.history : [])
      .filter((m: Any) => m && typeof m === 'object' && typeof m.content === 'string' && m.content.trim())
      .slice(-12)
      .map((m: Any) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: str(m.content, 2000) }));
    const workspace = body.workspace && typeof body.workspace === 'object' ? body.workspace : {};
    const input = { message, history, workspace };
    const prompt = assistantPrompt(input, lang);
    return {
      action,
      input,
      system: `${languageSystem(lang)} You are also a careful workspace assistant. You always return valid JSON and only propose allow-listed actions.`,
      parts: [{ text: prompt }],
      config: { temperature: 0.35, maxOutputTokens: 4096, responseMimeType: 'application/json' },
      parse: (text) => validateAssistant(extractJson(text), workspace),
      repairPrompt: (prev) =>
        `${prompt}\n\nYour previous output could not be used:\n"""${prev.slice(0, 4000)}"""\n\nReturn ONLY valid JSON: {"reply":"...","actions":[...]}. Use only allow-listed action types and exact payload keys. No code fences or commentary.`,
    };
  }

  throw new GatewayError('invalid_input', 'Unknown AI action.', 400);
}

// ---------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (req.method !== 'POST') return fail('invalid_input', 'Use POST for this endpoint.', 405);

  try {
    if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
      return fail('ai_unavailable', 'Supabase function environment is not configured.', 500);
    }
    const declaredLength = Number(req.headers.get('content-length') || 0);
    if (declaredLength > MAX_BODY_BYTES) return fail('file_too_large', 'The request is too large.', 413);

    const authHeader = req.headers.get('Authorization') || req.headers.get('authorization') || '';
    const token = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) return fail('unauthorized', 'Sign in to use AI features.', 401);

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: userData, error: userError } = await admin.auth.getUser(token);
    if (userError || !userData?.user) return fail('unauthorized', 'Your session expired. Sign in again.', 401);
    const userId = userData.user.id;

    let body: Any;
    try {
      body = await req.json();
    } catch {
      return fail('invalid_input', 'The request body is not valid JSON.', 400);
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return fail('invalid_input', 'The request body is not valid.', 400);

    const action = String(body.action || '');
    if (!ACTIONS.includes(action as Any)) return fail('invalid_input', 'Unknown AI action.', 400);

    const { data: profile } = await admin.from('profiles').select('language, ai_model_preference').eq('id', userId).maybeSingle();
    const lang = normLang(body.language || profile?.language);
    const preference = body.model_preference || profile?.ai_model_preference || 'auto';
    const chain = buildChain(preference);

    // The assistant workspace is always loaded server-side for the verified user.
    if (action === 'assistant_chat') {
      body.workspace = await loadAssistantWorkspace(admin, userId);
    }

    const task = prepare(body, lang);
    const result = await runTask({ admin, userId, chain }, task);

    return jsonResponse({
      data: result.data,
      modelUsed: result.modelUsed,
      fallbackTriggered: result.fallbackTriggered,
      cached: result.cached,
      remaining: result.remaining,
    });
  } catch (error: Any) {
    if (error instanceof GatewayError) return fail(error.code, error.message, error.status);
    console.error('ai-gateway error:', error?.message || error);
    return fail('ai_unavailable', 'The AI service is temporarily unavailable. Please try again shortly.', 502);
  }
});
