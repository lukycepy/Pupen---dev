import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let cached: SupabaseClient | null = null;

/**
 * Supabase klient s anon klíčem (platí RLS). V prohlížeči drží session v localStorage, používá PKCE
 * (kód z /auth/callback se vymění automaticky při inicializaci) a obnovuje tokeny.
 * Na serveru (anon dotazy na veřejná data) session neukládá.
 */
export function getSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error('Missing Supabase env');
  if (!cached) {
    const isBrowser = typeof window !== 'undefined';
    cached = createClient(url, key, {
      auth: {
        flowType: 'pkce',
        persistSession: isBrowser,
        autoRefreshToken: isBrowser,
        detectSessionInUrl: isBrowser,
      },
    });
  }
  return cached;
}

export function isSupabaseConfigured(): boolean {
  return !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
}

export const supabase = new Proxy(
  {},
  {
    get(_target, prop) {
      return (getSupabase() as any)[prop as any];
    },
  }
) as unknown as SupabaseClient;
