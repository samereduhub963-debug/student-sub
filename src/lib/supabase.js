import { createClient } from '@supabase/supabase-js';

const url = (import.meta.env.VITE_SUPABASE_URL || '').trim();
const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

const looksReal = (u, k) =>
  /^https:\/\/[a-z0-9-]+\.supabase\.(co|in)$/i.test(u) &&
  k.length > 40 &&
  !k.includes('YOUR_') &&
  !u.includes('YOUR_PROJECT_REF');

export const isSupabaseConfigured = looksReal(url, anonKey);

export const supabase = isSupabaseConfigured
  ? createClient(url, anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce',
      },
      global: { headers: { 'x-application-name': 'monostudy-ai' } },
    })
  : null;

const DEMO_KEY = 'monostudy:demo';
const DEMO_FORCED = import.meta.env.VITE_DEMO_MODE === 'true';

function announceDemoChange() {
  try {
    window.dispatchEvent(new Event('monostudy:demo-change'));
  } catch {
    /* ignore */
  }
}

/**
 * Demo mode is on when localStorage says '1', or by default when VITE_DEMO_MODE=true.
 * A stored '0' lets a user leave a VITE_DEMO_MODE=true default from Settings.
 */
export function isDemoMode() {
  try {
    const stored = localStorage.getItem(DEMO_KEY);
    if (stored === '1') return true;
    if (stored === '0') return false;
  } catch {
    /* ignore */
  }
  return DEMO_FORCED;
}

export function enterDemoMode() {
  try {
    localStorage.setItem(DEMO_KEY, '1');
  } catch {
    /* ignore */
  }
  announceDemoChange();
}

export function exitDemoMode() {
  try {
    if (DEMO_FORCED) localStorage.setItem(DEMO_KEY, '0');
    else localStorage.removeItem(DEMO_KEY);
  } catch {
    /* ignore */
  }
  announceDemoChange();
}

export const SUPABASE_URL = url;
export const SUPABASE_ANON_KEY = anonKey;
