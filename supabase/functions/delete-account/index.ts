// =====================================================================
// MonoStudy AI — delete-account Edge Function
// Deploy: supabase functions deploy delete-account
// Required secrets: none (SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY are injected by Supabase)
//
// Permanently deletes the signed-in user:
//  1. Verifies the user JWT.
//  2. Removes every object in the private study-assets bucket under the user's folder.
//  3. Deletes the auth user. All database rows cascade from auth.users -> profiles.
// =====================================================================

import { createClient } from 'npm:@supabase/supabase-js@2';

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
const BUCKET = 'study-assets';

function jsonResponse(body: Any, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function fail(code: string, message: string, status: number): Response {
  return jsonResponse({ error: { code, message } }, status);
}

/** Recursively list all file paths under a storage folder. */
async function listPaths(admin: Any, prefix: string, depth = 0): Promise<string[]> {
  if (depth > 5) return [];
  const paths: string[] = [];
  const { data, error } = await admin.storage.from(BUCKET).list(prefix, { limit: 1000, offset: 0 });
  if (error || !Array.isArray(data)) return paths;
  for (const item of data) {
    if (!item?.name) continue;
    const full = prefix ? `${prefix}/${item.name}` : item.name;
    // Supabase Storage returns folders with id === null (and metadata === null).
    if (item.id === null || item.id === undefined) {
      const nested = await listPaths(admin, full, depth + 1);
      paths.push(...nested);
    } else {
      paths.push(full);
    }
  }
  return paths;
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (req.method !== 'POST') return fail('invalid_input', 'Use POST for this endpoint.', 405);

  try {
    if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
      return fail('ai_unavailable', 'Supabase function environment is not configured.', 500);
    }
    const authHeader = req.headers.get('Authorization') || req.headers.get('authorization') || '';
    const token = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) return fail('unauthorized', 'Sign in again to delete your account.', 401);

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: userData, error: userError } = await admin.auth.getUser(token);
    if (userError || !userData?.user) return fail('unauthorized', 'Your session expired. Sign in again.', 401);
    const userId = userData.user.id;

    // Remove stored files first (best effort; failures must not leave the auth user behind).
    try {
      const paths = await listPaths(admin, userId);
      for (let i = 0; i < paths.length; i += 100) {
        await admin.storage.from(BUCKET).remove(paths.slice(i, i + 100));
      }
    } catch (storageError: Any) {
      console.error('delete-account storage cleanup warning:', storageError?.message || storageError);
    }

    const { error: deleteError } = await admin.auth.admin.deleteUser(userId);
    if (deleteError) {
      console.error('delete-account failed:', deleteError.message);
      // If the user is already gone, treat it as success.
      if (!String(deleteError.message || '').toLowerCase().includes('not found')) {
        return fail('ai_unavailable', 'Could not delete the account. Please try again or contact support.', 500);
      }
    }

    return jsonResponse({ success: true });
  } catch (error: Any) {
    console.error('delete-account error:', error?.message || error);
    return fail('ai_unavailable', 'Could not delete the account. Please try again.', 500);
  }
});
