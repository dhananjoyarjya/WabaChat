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

export class ApiError extends Error {
  status: number;
  migrationRequired?: boolean;

  constructor(message: string, status: number, migrationRequired?: boolean) {
    super(message);
    this.status = status;
    this.migrationRequired = migrationRequired;
  }
}

export async function apiGet<T = unknown>(path: string): Promise<T> {
  const token = await getAccessToken();
  const res = await fetch(path, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const data = (await res.json().catch(() => ({}))) as T & {
    error?: string;
    migrationRequired?: boolean;
  };
  if (!res.ok) {
    throw new ApiError(data.error || `Request failed (${res.status})`, res.status, data.migrationRequired);
  }
  return data;
}

export async function apiPatch<T = unknown>(
  path: string,
  body: Record<string, unknown>
): Promise<T> {
  const token = await getAccessToken();
  const res = await fetch(path, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T & {
    error?: string;
    migrationRequired?: boolean;
  };
  if (!res.ok) {
    throw new ApiError(data.error || `Request failed (${res.status})`, res.status, data.migrationRequired);
  }
  return data;
}

export async function apiDelete<T = unknown>(path: string): Promise<T> {
  const token = await getAccessToken();
  const res = await fetch(path, {
    method: 'DELETE',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const data = (await res.json().catch(() => ({}))) as T & {
    error?: string;
    migrationRequired?: boolean;
  };
  if (!res.ok) {
    throw new ApiError(data.error || `Request failed (${res.status})`, res.status, data.migrationRequired);
  }
  return data;
}

export async function uploadQuickReplyMedia<T = unknown>(
  file: File,
  onProgress?: (percent: number) => void
): Promise<T> {
  const token = await getAccessToken();
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/quick-replies/media/upload');
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    }
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(Math.min(100, Math.round((ev.loaded / ev.total) * 100)));
      }
    };
    xhr.onload = () => {
      try {
        const json = JSON.parse(xhr.responseText || '{}') as T & { error?: string };
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(json);
        } else {
          reject(new Error(json.error || `Upload failed (${xhr.status})`));
        }
      } catch {
        reject(new Error(`Upload failed (${xhr.status})`));
      }
    };
    xhr.onerror = () => reject(new Error('Network error while uploading media file.'));
    const form = new FormData();
    form.append('file', file);
    xhr.send(form);
  });
}

