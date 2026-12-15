import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/auth';
import { POLL_COLUMNS, POLLS_MODULE } from '@/lib/polls';
import { getModuleAccess, getReaderSupabase } from '@/lib/public-content';
import { POLL_HEADERS } from './shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Seznam viditelných anket (RLS: modul viditelný, stav open/closed, cílová skupina). */
export async function GET() {
  const client = await getReaderSupabase();
  const access = await getModuleAccess(POLLS_MODULE, client);
  if (access === 'login') return jsonError('unauthorized', 401);
  if (access !== 'ok' || !client) return jsonError('not_found', 404);
  const { data, error } = await client.from('polls').select(POLL_COLUMNS).in('status', ['open', 'closed']).order('created_at', { ascending: false }).limit(100);
  if (error) {
    console.error('[polls]', error.message);
    return jsonError('server_error', 500);
  }
  return NextResponse.json({ items: data ?? [] }, { headers: POLL_HEADERS });
}
