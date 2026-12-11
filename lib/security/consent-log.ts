import { getServerSupabase } from '@/lib/supabase-server';

export const CONSENT_VERSION = '2026-12';

/** Zápis udělení / odvolání souhlasu. Nikdy nevyhazuje – logování nesmí rozbít hlavní tok. */
export async function logConsent(input: {
  userId?: string | null;
  email?: string | null;
  type: string;
  granted: boolean;
  version?: string;
  source?: string;
}) {
  try {
    const res = await getServerSupabase().from('consent_log').insert([
      {
        user_id: input.userId || null,
        email: input.email ? String(input.email).toLowerCase().slice(0, 200) : null,
        consent_type: input.type.slice(0, 60),
        granted: input.granted,
        version: input.version || CONSENT_VERSION,
        source: input.source ? input.source.slice(0, 60) : null,
      },
    ]);
    return !res.error;
  } catch {
    return false;
  }
}

/** Zápis GDPR žádosti (30denní lhůta se dopočítá v DB). Best-effort. */
export async function logGdprRequest(input: { userId?: string | null; email?: string | null; type: 'export' | 'delete' | 'rectify' | 'restrict' | 'object' | 'other'; done?: boolean }) {
  try {
    const res = await getServerSupabase().from('gdpr_requests').insert([
      {
        user_id: input.userId || null,
        email: input.email ? String(input.email).toLowerCase().slice(0, 200) : null,
        request_type: input.type,
        status: input.done ? 'done' : 'open',
        handled_at: input.done ? new Date().toISOString() : null,
      },
    ]);
    return !res.error;
  } catch {
    return false;
  }
}
