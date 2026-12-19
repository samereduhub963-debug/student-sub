import { isDemoMode, supabase, SUPABASE_URL, SUPABASE_ANON_KEY } from '@/lib/supabase';
import { AppError, toAppError } from '@/lib/errors';
import { runDemoAi } from './demoAi';
import { api } from './api';
import { localGet } from '@/lib/utils';

const CODE_MAP = {
  daily_limit: 'dailyLimit',
  rate_limit: 'rateLimit',
  invalid_json: 'invalidJson',
  invalid_quiz: 'invalidQuiz',
  auth_expired: 'authExpired',
  unauthorized: 'authExpired',
  timeout: 'timeout',
  file_too_large: 'fileTooLarge',
  storage_cap: 'storageCap',
  invalid_input: 'invalidInput',
  no_content: 'noContent',
  ai_unavailable: 'aiUnavailable',
  forbidden: 'forbidden',
  not_found: 'notFound',
  cancelled: 'cancelled',
};

function mapGatewayError(status, body, rawText = '') {
  const code = body?.error?.code || body?.code || '';
  const message = body?.error?.message || body?.message || rawText || `Request failed (${status})`;
  if (CODE_MAP[code]) return new AppError(CODE_MAP[code], message, { status });
  if (status === 401) return new AppError('authExpired', message, { status });
  if (status === 429) return new AppError('rateLimit', message, { status });
  if (status === 413) return new AppError('fileTooLarge', message, { status });
  if (status === 408 || status === 504) return new AppError('timeout', message, { status });
  if (status >= 500) return new AppError('aiUnavailable', message, { status });
  return new AppError('unknown', message, { status });
}

/**
 * Run an AI action. In Supabase mode this always calls the secure Edge Function with
 * the user's JWT. In demo mode it uses a local sample generator.
 *
 * Returns { data, modelUsed, fallbackTriggered, cached }.
 */
export async function runAi(action, payload = {}, { signal, language = 'en', modelPreference = null } = {}) {
  const pref = modelPreference || localGet('monostudy:aiModel', 'auto') || 'auto';
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new AppError('offline');
  }
  if (isDemoMode()) {
    const data = await runDemoAi(action, { ...payload, language }, { signal });
    await api._consumeAiRequest?.();
    return { data, modelUsed: 'demo-local', fallbackTriggered: false, cached: false };
  }
  if (!supabase) throw new AppError('unknown', 'Supabase is not configured');

  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  const token = sessionData?.session?.access_token;
  if (sessionError || !token) throw new AppError('authExpired', 'No active session', { status: 401 });

  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/ai-gateway`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ action, language, model_preference: pref !== 'auto' ? pref : undefined, ...payload }),
      signal,
    });
    const raw = await res.text();
    let body = null;
    try {
      body = raw ? JSON.parse(raw) : null;
    } catch {
      body = null;
    }
    if (!res.ok) throw mapGatewayError(res.status, body, raw);
    if (!body || typeof body !== 'object' || body.data === undefined) {
      throw new AppError('invalidJson', 'Unexpected gateway response');
    }
    if (body.fallbackTriggered && body.modelUsed) {
      api.logFallback?.(body.modelUsed).catch(() => {});
    }
    return {
      data: body.data,
      modelUsed: body.modelUsed || 'unknown',
      fallbackTriggered: Boolean(body.fallbackTriggered),
      cached: Boolean(body.cached),
      remaining: body.remaining,
    };
  } catch (error) {
    throw toAppError(error);
  }
}

/** Small helper for a button cooldown. */
export function isAbortError(error) {
  return error?.name === 'AbortError' || error?.code === 'cancelled';
}
