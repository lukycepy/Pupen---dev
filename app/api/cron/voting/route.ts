import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, jsonError, logSystemAction } from '@/lib/auth';
import { acquireCronLock, cronAuthorized, recordCronRun } from '@/lib/cron';
import { getServerSupabase } from '@/lib/supabase-server';
import { QUESTION_COLUMNS, VOTING_REMINDER_HOURS, normalizeQuestion } from '@/lib/voting';
import { sendNonVoterReminders } from '@/lib/voting-reminders';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Automatizace hlasování (spouštět každých 5 minut s `Authorization: Bearer $CRON_SECRET`):
 *  1. AUT-032 / VOT-007: uzavře otevřené body po `closes_at`.
 *  2. VOT-007: v probíhající schůzi otevře první čekající bod s `opens_at` v minulosti (jen když žádný bod neběží).
 *  3. VOT-008 / AUT-031: u schůzí s `remind_non_voters = true` pošle 24 h před `closes_at` upozornění členům,
 *     kteří ještě nehlasovali (jednou na bod; `reminder_sent_at` se nastaví atomicky před odesláním).
 * Každá změna jde do audit logu jako systémová akce. Zápis z bodu 1 se tiskne ručně (/admin/hlasovani/[id]/zapis).
 */
export async function POST(req: Request) {
  if (!cronAuthorized(req)) return jsonError('unauthorized', 401);
  if (!(await acquireCronLock(req))) return new Response(JSON.stringify({ skipped: 'locked' }), { status: 202, headers: { 'Content-Type': 'application/json' } });
  const supabase = getServerSupabase();
  const now = new Date();
  const result = { closed: 0, opened: 0, reminded_questions: 0, reminder_emails: 0 };
  try {
    // 1) Uzavření po konci okna
    const { data: closed, error: closeError } = await supabase
      .from('voting_questions')
      .update({ status: 'closed' })
      .eq('status', 'open')
      .lte('closes_at', now.toISOString())
      .select('id, session_id, title_cs');
    if (closeError) throw closeError;
    for (const q of closed ?? []) {
      result.closed += 1;
      await logSystemAction({ action: 'voting_question.auto_closed', targetType: 'voting_question', targetId: q.id as string, details: { session_id: q.session_id } });
    }

    // 2) Plánované otevření v probíhající schůzi
    const { data: active, error: activeError } = await supabase.from('voting_sessions').select('id, remind_non_voters').eq('status', 'active');
    if (activeError) throw activeError;
    for (const session of active ?? []) {
      const { data: rows, error } = await supabase
        .from('voting_questions')
        .select(QUESTION_COLUMNS)
        .eq('session_id', session.id)
        .in('status', ['open', 'pending'])
        .order('sort_order', { ascending: true });
      if (error) throw error;
      const questions = (rows ?? []).map((r) => normalizeQuestion(r as Record<string, unknown>));
      if (questions.some((q) => q.status === 'open')) continue;
      const due = questions.find((q) => q.status === 'pending' && q.opens_at && Date.parse(q.opens_at) <= now.getTime() && (!q.closes_at || Date.parse(q.closes_at) > now.getTime()));
      if (!due) continue;
      const { error: openError } = await supabase.from('voting_questions').update({ status: 'open' }).eq('id', due.id).eq('status', 'pending');
      if (openError) {
        // Souběh s ručním otevřením (unikátní index jednoho otevřeného bodu) není chyba cronu.
        if (openError.code === '23505') continue;
        throw openError;
      }
      result.opened += 1;
      await logSystemAction({ action: 'voting_question.auto_opened', targetType: 'voting_question', targetId: due.id, details: { session_id: session.id } });
    }

    // 3) Upozornění nehlasujícím
    const remindSessions = (active ?? []).filter((s) => s.remind_non_voters === true).map((s) => s.id as string);
    if (remindSessions.length) {
      const horizon = new Date(now.getTime() + VOTING_REMINDER_HOURS * 3600_000).toISOString();
      const { data: claimed, error } = await supabase
        .from('voting_questions')
        .update({ reminder_sent_at: now.toISOString() })
        .in('session_id', remindSessions)
        .eq('status', 'open')
        .is('reminder_sent_at', null)
        .gt('closes_at', now.toISOString())
        .lte('closes_at', horizon)
        .select(QUESTION_COLUMNS);
      if (error) throw error;
      for (const row of claimed ?? []) {
        const q = normalizeQuestion(row as Record<string, unknown>);
        const sent = await sendNonVoterReminders(q);
        result.reminded_questions += 1;
        result.reminder_emails += sent;
        await logSystemAction({ action: 'voting_question.non_voters_reminded', targetType: 'voting_question', targetId: q.id, details: { emails: sent } });
      }
    }

    await recordCronRun('voting', true, result);
    return NextResponse.json({ ok: true, ...result }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[cron/voting]', error instanceof Error ? error.message : error);
    await recordCronRun('voting', false, { ...result, error: 'server_error' });
    return jsonError('server_error', 500);
  }
}
