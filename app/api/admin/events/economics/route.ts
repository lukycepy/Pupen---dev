import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { writeAdminAudit } from '@/lib/admin-audit';
import { badRequest, isUuid, routeError } from '@/lib/http/route-error';
import { EVENT_EXPENSE_CATEGORIES } from '@/lib/events/expenses';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const expenseInput = z.object({
  category: z.enum(EVENT_EXPENSE_CATEGORIES).default('other'),
  description: z.string().trim().max(500).default(''),
  amount_czk: z.coerce.number().min(0).max(100_000_000),
  spent_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  receipt_url: z
    .string()
    .trim()
    .max(1000)
    .nullish()
    .transform((v) => (v ? v : null))
    .refine((v) => !v || /^https?:\/\//i.test(v), 'INVALID_URL'),
});

type RsvpRow = { id: string; status: string | null; attendees: unknown; price_total: number | string | null; paid_at: string | null; cancelled_at: string | null };

const round2 = (n: number) => Math.round(n * 100) / 100;

/** GET /api/admin/events/economics?eventId=… – příjmy ze zaplacených RSVP, ruční náklady a bilance. */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'events', 'view');
    const eventId = new URL(req.url).searchParams.get('eventId');
    if (!isUuid(eventId)) return badRequest('INVALID_EVENT');
    const supabase = getServerSupabase();
    const [event, rsvps, expenses] = await Promise.all([
      supabase.from('events').select('id, title, date').eq('id', eventId).maybeSingle(),
      supabase.from('rsvp').select('id, status, attendees, price_total, paid_at, cancelled_at').eq('event_id', eventId),
      supabase.from('event_expenses').select('*').eq('event_id', eventId).order('spent_on', { ascending: true }).order('created_at', { ascending: true }),
    ]);
    for (const r of [event, rsvps, expenses]) if (r.error) throw r.error;
    if (!event.data) throw new Error('NOT_FOUND');

    let income = 0;
    let paidRegistrations = 0;
    let participants = 0;
    for (const r of (rsvps.data || []) as RsvpRow[]) {
      const cancelled = r.status === 'cancelled' || !!r.cancelled_at;
      if (cancelled || r.status === 'waitlist') continue;
      const people = Array.isArray(r.attendees) && r.attendees.length ? r.attendees.length : 1;
      participants += people;
      if (r.paid_at) {
        paidRegistrations += 1;
        income += Number(r.price_total || 0);
      }
    }
    const expenseRows = expenses.data || [];
    const costs = expenseRows.reduce((s, e) => s + Number(e.amount_czk || 0), 0);
    const net = income - costs;
    return NextResponse.json({
      ok: true,
      event: event.data,
      summary: {
        income: round2(income),
        costs: round2(costs),
        net: round2(net),
        paidRegistrations,
        participants,
        netPerParticipant: participants ? round2(net / participants) : null,
        costPerParticipant: participants ? round2(costs / participants) : null,
      },
      expenses: expenseRows,
    });
  } catch (e) {
    return routeError(e);
  }
}

/** POST { action: expense_create | expense_update | expense_delete } */
export async function POST(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireModulePermission(req, 'events', 'edit');
    const body = ((await req.json().catch(() => ({}))) || {}) as Record<string, unknown>;
    const supabase = getServerSupabase();
    const actor = user.email || null;
    const audit = (a: string, targetId: string, details?: unknown) => writeAdminAudit({ adminEmail: actor, action: a, targetId, details });

    switch (String(body.action || '')) {
      case 'expense_create': {
        if (!isUuid(body.eventId)) return badRequest('INVALID_EVENT');
        const parsed = expenseInput.safeParse(body.expense);
        if (!parsed.success) return badRequest('INVALID_INPUT');
        const ins = await supabase.from('event_expenses').insert([{ ...parsed.data, event_id: body.eventId, created_by_email: actor }]).select('*').single();
        if (ins.error) throw ins.error;
        await audit('EVENT_EXPENSE_CREATE', String(body.eventId), { expenseId: ins.data.id, amount: ins.data.amount_czk, category: ins.data.category });
        return NextResponse.json({ ok: true, expense: ins.data });
      }
      case 'expense_update': {
        if (!isUuid(body.id)) return badRequest('MISSING_ID');
        const parsed = expenseInput.safeParse(body.expense);
        if (!parsed.success) return badRequest('INVALID_INPUT');
        const up = await supabase.from('event_expenses').update({ ...parsed.data, updated_at: new Date().toISOString() }).eq('id', body.id).select('*').maybeSingle();
        if (up.error) throw up.error;
        if (!up.data) throw new Error('NOT_FOUND');
        await audit('EVENT_EXPENSE_UPDATE', up.data.event_id, { expenseId: up.data.id, amount: up.data.amount_czk });
        return NextResponse.json({ ok: true, expense: up.data });
      }
      case 'expense_delete': {
        if (!isUuid(body.id)) return badRequest('MISSING_ID');
        const del = await supabase.from('event_expenses').delete().eq('id', body.id).select('id, event_id, amount_czk');
        if (del.error) throw del.error;
        if (!del.data?.length) throw new Error('NOT_FOUND');
        await audit('EVENT_EXPENSE_DELETE', del.data[0].event_id, { expenseId: del.data[0].id, amount: del.data[0].amount_czk });
        return NextResponse.json({ ok: true });
      }
      default:
        return badRequest('UNKNOWN_ACTION');
    }
  } catch (e) {
    return routeError(e);
  }
}
