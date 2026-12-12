import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from './constants';

const FALLBACK_URL = 'https://ndlfdxkmuxhwvyghhpen.supabase.co';
const FALLBACK_KEY = 'sb_publishable_PCECNcl-hLOgQKP3xwTc5g_ZVZHVXwG';

function createSafeSupabaseClient(): SupabaseClient {
  const options = {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  };
  try {
    return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, options);
  } catch {
    return createClient(FALLBACK_URL, FALLBACK_KEY, options);
  }
}

export const supabase = createSafeSupabaseClient();
