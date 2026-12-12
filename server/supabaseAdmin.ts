import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const DEFAULT_SUPABASE_URL = 'https://ndlfdxkmuxhwvyghhpen.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_PCECNcl-hLOgQKP3xwTc5g_ZVZHVXwG';

function resolveServerSupabaseUrl(...candidates: Array<string | undefined>): string {
  for (const raw of candidates) {
    if (!raw) continue;
    const cleaned = raw.trim().replace(/^['"]|['"]$/g, '');
    if (!cleaned || cleaned.startsWith('MY_')) continue;
    const candidate = /^[a-z0-9-]+\.supabase\.co(\/.*)?$/i.test(cleaned)
      ? `https://${cleaned}`
      : cleaned;
    try {
      const parsed = new URL(candidate);
      if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && parsed.hostname.includes('.')) {
        return parsed.origin;
      }
    } catch {
      // Try next candidate
    }
  }
  return DEFAULT_SUPABASE_URL;
}

function resolveServerAnonKey(...candidates: Array<string | undefined>): string {
  for (const raw of candidates) {
    if (!raw) continue;
    const cleaned = raw.trim().replace(/^['"]|['"]$/g, '');
    if (cleaned && !cleaned.startsWith('MY_')) return cleaned;
  }
  return DEFAULT_SUPABASE_ANON_KEY;
}

export const SUPABASE_URL = resolveServerSupabaseUrl(
  process.env.SUPABASE_URL,
  process.env.VITE_SUPABASE_URL
);

export const SUPABASE_ANON_KEY = resolveServerAnonKey(
  process.env.SUPABASE_ANON_KEY,
  process.env.VITE_SUPABASE_ANON_KEY
);

export function getSupabaseAdmin(): SupabaseClient | null {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) return null;
  return createClient(SUPABASE_URL, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function getSupabaseForToken(jwt: string): SupabaseClient {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
