import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, jsonError, logSystemAction } from '@/lib/auth';
import { trashCutoffIso } from '@/lib/admin-content-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const token = (req.headers.get('authorization') || '').match(/^Bearer\s+(.+)$/i)?.[1]?.trim() || '';
  const a = Buffer.from(token);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Retence Modulu 2 (spouští cron s `Authorization: Bearer $CRON_SECRET`, např. jednou denně):
 *   * zprávy z kontaktního formuláře po expires_at (12 měsíců, CUST-002),
 *   * články a akce v koši déle než 30 dní (ADM-019).
 * Každé promazání se zapíše do audit logu jako systémová akce.
 */
export async function POST(req: Request) {
  if (!authorized(req)) return jsonError('unauthorized', 401);
  try {
    const supabase = getServerSupabase();
    const now = new Date().toISOString();
    const cutoff = trashCutoffIso();
    const [messages, articles, events] = await Promise.all([
      supabase.from('contact_messages').delete().lt('expires_at', now).select('id'),
      supabase.from('articles').delete().lt('deleted_at', cutoff).select('id'),
      supabase.from('events').delete().lt('deleted_at', cutoff).select('id'),
    ]);
    for (const result of [messages, articles, events]) if (result.error) throw result.error;
    const counts = { contact_messages: messages.data?.length ?? 0, articles: articles.data?.length ?? 0, events: events.data?.length ?? 0 };
    if (counts.contact_messages || counts.articles || counts.events) {
      await logSystemAction({ action: 'content.retention_purged', targetType: 'retention', details: counts });
    }
    return NextResponse.json({ ok: true, ...counts }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[cron/content-retention]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
