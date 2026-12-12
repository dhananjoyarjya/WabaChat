import { supabase } from './supabase';

async function getAccessToken(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token || '';
}

export async function apiPost<T = unknown>(
  path: string,
  body: Record<string, unknown>,
  edgeFunctionFallback?: string
): Promise<T> {
  const token = await getAccessToken();
  const res = await fetch(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });

  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (res.ok) return data;

  if (edgeFunctionFallback && (res.status === 503 || res.status === 404)) {
    const fnRes = await supabase.functions.invoke(edgeFunctionFallback, { body });
    if (!fnRes.error && fnRes.data) {
      return fnRes.data as T;
    }
    if (fnRes.error) {
      throw new Error(fnRes.error.message || data.error || 'Request failed');
    }
  }

  throw new Error(data.error || `Request failed (${res.status})`);
}

export async function apiGet<T = unknown>(path: string): Promise<T> {
  const token = await getAccessToken();
  const res = await fetch(path, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}
