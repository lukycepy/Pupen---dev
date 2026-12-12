import { NextResponse } from 'next/server';
import { requireCronRequest } from '@/lib/cron-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import {
  createNotifications,
  pragueDay,
  pragueDayStartIso,
  resolveUserIdByAssignee,
  userIdsByEmails,
  type NotificationInput,
} from '@/lib/notifications/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type LoanRow = { id: string; item_id: string; borrower_user_id: string | null; qty: number; date_to: string; status: string };
type EventRow = { id: string; title: string; date: string; location: string | null };
type TaskRow = { id: string; event_id: string; title: string; assignee: string | null; due_date: string | null };

const INACTIVE_RSVP = ['cancelled', 'expired', 'waitlist', 'rejected', 'refunded'];

/**
 * Denní připomínky do in-app notifikací (spouštět 1× denně systémovým cronem).
 * - výpůjčky majetku s vrácením do 24 h a po termínu,
 * - akce začínající zítra (přihlášení účastníci, tým akce, řešitelé otevřených úkolů),
 * - úkoly z checklistů s termínem zítra.
 * Každá notifikace má dedupe_key, opakované spuštění tedy nic nezdvojí.
 */
async function handle(req: Request) {
  if (!(await requireCronRequest(req))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const sb = getServerSupabase();
  const today = pragueDay(0);
  const tomorrow = pragueDay(1);
  const out: NotificationInput[] = [];
  const stats = { loansDue: 0, loansOverdue: 0, events: 0, tasks: 0, created: 0 };

  // 1) Výpůjčky majetku
  try {
    const loans = await sb
      .from('inventory_loans')
      .select('id, item_id, borrower_user_id, qty, date_to, status')
      .in('status', ['borrowed', 'overdue'])
      .lte('date_to', tomorrow)
      .limit(1000);
    const rows = (loans.data || []) as LoanRow[];
    const itemIds = [...new Set(rows.map((r) => r.item_id))];
    const items = itemIds.length ? await sb.from('inventory_items').select('id, name').in('id', itemIds) : { data: [] };
    const names = new Map(((items.data || []) as Array<{ id: string; name: string }>).map((i) => [i.id, i.name]));
    const overdueIds: string[] = [];
    for (const l of rows) {
      const name = names.get(l.item_id) || 'majetek';
      const overdue = l.date_to < today;
      if (overdue && l.status !== 'overdue') overdueIds.push(l.id);
      if (!l.borrower_user_id) continue;
      if (overdue) {
        stats.loansOverdue += 1;
        out.push({
          userId: l.borrower_user_id,
          type: 'loan_overdue',
          title: `Výpůjčka po termínu: ${name}`,
          body: `Termín vrácení (${l.date_to}) už uplynul. Vrať prosím ${l.qty}× ${name} co nejdřív.`,
          linkUrl: '/cs/clen#inventory',
          dedupeKey: `loan_overdue:${l.id}:${l.date_to}`,
        });
      } else {
        stats.loansDue += 1;
        out.push({
          userId: l.borrower_user_id,
          type: 'loan_status',
          title: `Blíží se vrácení: ${name}`,
          body: `Termín vrácení je ${l.date_to === today ? 'dnes' : 'zítra'} (${l.date_to}).`,
          linkUrl: '/cs/clen#inventory',
          dedupeKey: `loan_due:${l.id}:${l.date_to}`,
        });
      }
    }
    if (overdueIds.length) await sb.from('inventory_loans').update({ status: 'overdue' }).in('id', overdueIds);
  } catch {}

  // 2) Akce začínající zítra
  try {
    const from = pragueDayStartIso(tomorrow);
    const to = pragueDayStartIso(pragueDay(2));
    const ev = await sb.from('events').select('id, title, date, location').gte('date', from).lt('date', to).not('published_at', 'is', null).limit(50);
    const events = (ev.data || []) as EventRow[];
    for (const e of events) {
      stats.events += 1;
      const when = new Date(e.date).toLocaleTimeString('cs-CZ', { timeZone: 'Europe/Prague', hour: '2-digit', minute: '2-digit' });
      const recipients = new Set<string>();

      const rs = await sb.from('rsvp').select('email, status').eq('event_id', e.id).limit(2000);
      const emails = ((rs.data || []) as Array<{ email: string | null; status: string | null }>)
        .filter((r) => !INACTIVE_RSVP.includes(String(r.status || '').toLowerCase()))
        .map((r) => String(r.email || ''));
      for (const id of (await userIdsByEmails(emails)).values()) recipients.add(id);

      const staff = await sb.from('event_staff').select('user_id').eq('event_id', e.id).limit(500);
      for (const s of (staff.data || []) as Array<{ user_id: string | null }>) if (s.user_id) recipients.add(s.user_id);

      const shifts = await sb.from('event_shifts').select('id').eq('event_id', e.id).limit(200);
      const shiftIds = ((shifts.data || []) as Array<{ id: string }>).map((s) => s.id);
      if (shiftIds.length) {
        const asg = await sb.from('event_shift_assignments').select('user_id, status').in('shift_id', shiftIds).limit(2000);
        for (const a of (asg.data || []) as Array<{ user_id: string | null; status: string | null }>) {
          if (a.user_id && !['cancelled', 'declined', 'rejected'].includes(String(a.status || ''))) recipients.add(a.user_id);
        }
      }

      for (const userId of recipients) {
        out.push({
          userId,
          type: 'event_reminder',
          title: `Zítra: ${e.title}`,
          body: [`Začátek v ${when}`, e.location].filter(Boolean).join(' · '),
          linkUrl: `/cs/akce/${e.id}`,
          dedupeKey: `event_reminder:${e.id}:${userId}`,
        });
      }

      // Řešitelé nedokončených úkolů akce
      const tasks = await sb.from('event_checklists').select('id, event_id, title, assignee, due_date').eq('event_id', e.id).eq('done', false).limit(300);
      for (const t of (tasks.data || []) as TaskRow[]) {
        const uid = await resolveUserIdByAssignee(t.assignee);
        if (!uid) continue;
        stats.tasks += 1;
        out.push({
          userId: uid,
          type: 'checklist_due',
          title: `Nedokončený úkol před akcí: ${t.title}`,
          body: `Akce „${e.title}“ začíná zítra.`,
          linkUrl: '/cs/admin/dashboard#events',
          dedupeKey: `checklist_event:${t.id}:${e.id}`,
        });
      }
    }
  } catch {}

  // 3) Úkoly s termínem zítra
  try {
    const tasks = await sb.from('event_checklists').select('id, event_id, title, assignee, due_date').eq('done', false).eq('due_date', tomorrow).limit(500);
    for (const t of (tasks.data || []) as TaskRow[]) {
      const uid = await resolveUserIdByAssignee(t.assignee);
      if (!uid) continue;
      stats.tasks += 1;
      out.push({
        userId: uid,
        type: 'checklist_due',
        title: `Úkol na zítra: ${t.title}`,
        body: `Termín ${t.due_date}.`,
        linkUrl: '/cs/admin/dashboard#events',
        dedupeKey: `checklist_due:${t.id}:${t.due_date}`,
      });
    }
  } catch {}

  stats.created = await createNotifications(out);
  return NextResponse.json({ ok: true, today, ...stats });
}

export async function GET(req: Request) {
  return handle(req);
}

export async function POST(req: Request) {
  return handle(req);
}
