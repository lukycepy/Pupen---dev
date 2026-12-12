import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { writeAdminAudit } from '@/lib/admin-audit';
import { badRequest, isUuid, routeError } from '@/lib/http/route-error';
import { QUESTION_STATUSES, moderateQuestion, sortQuestions, type EventQuestion, type QuestionStatus } from '@/lib/events/questions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET ?event=<uuid> → všechny dotazy akce (včetně čekajících a skrytých) + přepínač. */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'event_live', 'view');
    const id = new URL(req.url).searchParams.get('event');
    if (!isUuid(id)) return badRequest('INVALID_ID');
    const sb = getServerSupabase();
    const [ev, qs] = await Promise.all([
      sb.from('events').select('questions_enabled').eq('id', id).maybeSingle(),
      sb.from('event_questions').select('id, event_id, question_text, author_name, upvotes, status, is_pinned, answered_at, created_at').eq('event_id', id).order('created_at', { ascending: false }).limit(1000),
    ]);
    if (qs.error) throw qs.error;
    return NextResponse.json({
      ok: true,
      enabled: !ev.error && !!(ev.data as { questions_enabled?: boolean } | null)?.questions_enabled,
      questions: sortQuestions((qs.data || []) as EventQuestion[]),
    });
  } catch (e) {
    return routeError(e);
  }
}

/** POST { action: 'toggle', event_id, enabled } | { action: 'moderate', id, status?, is_pinned? } | { action: 'delete', id } */
export async function POST(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireModulePermission(req, 'event_live', 'edit');
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const sb = getServerSupabase();
    const audit = (action: string, target: string) => writeAdminAudit({ adminEmail: user.email, action: `EVENT_QUESTIONS:${action}`, targetId: target });
    if (b.action === 'toggle') {
      if (!isUuid(b.event_id)) return badRequest('INVALID_ID');
      const r = await sb.from('events').update({ questions_enabled: !!b.enabled }).eq('id', b.event_id);
      if (r.error) throw r.error;
      await audit(b.enabled ? 'on' : 'off', b.event_id);
      return NextResponse.json({ ok: true });
    }
    if (!isUuid(b.id)) return badRequest('INVALID_ID');
    if (b.action === 'moderate') {
      const status = typeof b.status === 'string' && (QUESTION_STATUSES as readonly string[]).includes(b.status) ? (b.status as QuestionStatus) : undefined;
      const pinned = typeof b.is_pinned === 'boolean' ? b.is_pinned : undefined;
      if (!status && pinned === undefined) return badRequest('INVALID_INPUT');
      await moderateQuestion(b.id, { status, is_pinned: pinned }, user.email || null);
      await audit(status || (pinned ? 'pin' : 'unpin'), b.id);
      return NextResponse.json({ ok: true });
    }
    if (b.action === 'delete') {
      const r = await sb.from('event_questions').delete().eq('id', b.id);
      if (r.error) throw r.error;
      await audit('delete', b.id);
      return NextResponse.json({ ok: true });
    }
    return badRequest('INVALID_ACTION');
  } catch (e) {
    return routeError(e);
  }
}
