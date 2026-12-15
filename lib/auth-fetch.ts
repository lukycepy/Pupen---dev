'use client';

import { getSupabase } from '@/lib/supabase';

/** Chyba z API s kódem (`{ error: '<code>' }`), který UI přeloží přes slovník. */
export class ApiError extends Error {
  constructor(public status: number, public code: string) {
    super(code);
    this.name = 'ApiError';
  }
}

/** fetch na vlastní API s Bearer tokenem aktuální session. */
export async function authFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  let token: string | null = null;
  try {
    const { data } = await getSupabase().auth.getSession();
    token = data.session?.access_token ?? null;
  } catch {
    token = null;
  }
  const headers = new Headers(init.headers);
  // U FormData nastaví Content-Type (s boundary) prohlížeč sám.
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const res = await fetch(path, { ...init, headers, cache: 'no-store' });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, typeof body?.error === 'string' ? body.error : 'server_error');
  return body as T;
}

/** GET binárních dat z vlastního API s Bearer tokenem (např. dešifrované přílohy). */
export async function authFetchBlob(path: string): Promise<Blob> {
  let token: string | null = null;
  try {
    const { data } = await getSupabase().auth.getSession();
    token = data.session?.access_token ?? null;
  } catch {
    token = null;
  }
  const res = await fetch(path, { headers: token ? { Authorization: `Bearer ${token}` } : {}, cache: 'no-store' });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(res.status, typeof body?.error === 'string' ? body.error : 'server_error');
  }
  return res.blob();
}
