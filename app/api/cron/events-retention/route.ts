import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, jsonError, logSystemAction } from '@/lib/auth';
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
 * GDPR retence registrací (CUST-002, SEC-015). Spouští cron s `Authorization: Bearer $CRON_SECRET`, např. jednou denně.
 * U akcí, které skončily před víc než `registration_retention_days` dny (výchozí 90), DB funkce
 * anonymize_event_registrations() přepíše jméno, e-mail, telefon a odpovědi a vymění token vstupenky.
 * Částka a variabilní symbol zůstávají kvůli účetnictví. Výsledek jde do audit logu jako systémová akce.
 */
export async function POST(req: Request) {
  if (!authorized(req)) return jsonError('unauthorized', 401);
  try {
    const { data, error } = await getServerSupabase().rpc('anonymize_event_registrations');
    if (error) throw error;
    const anonymized = typeof data === 'number' ? data : 0;
    if (anonymized) await logSystemAction({ action: 'event_registration.anonymized', targetType: 'retention', details: { anonymized } });
    // Dotazy pro hosta (EVT-044) mohou obsahovat jméno: po 90 dnech se mažou.
    const { error: questionsError } = await getServerSupabase().from('event_questions').delete().lt('created_at', new Date(Date.now() - 90 * 86_400_000).toISOString());
    if (questionsError) console.error('[cron/events-retention] questions', questionsError.message);
    return NextResponse.json({ ok: true, anonymized }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[cron/events-retention]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
