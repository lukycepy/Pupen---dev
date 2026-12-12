import { NextResponse } from 'next/server';
import { createNotification, resolveUserIdByAssignee } from '@/lib/notifications/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { writeAdminAudit } from '@/lib/admin-audit';
import { badRequest, isUuid, routeError } from '@/lib/http/route-error';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** GET ?event=<uuid> – úkoly akce a šablony. */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'events', 'view');
    const event = new URL(req.url).searchParams.get('event');
    if (!isUuid(event)) return badRequest('INVALID_ID');
    const sb = getServerSupabase();
    const [tasks, tpl] = await Promise.all([
      sb.from('event_checklists').select('*').eq('event_id', event).order('sort_order').order('created_at'),
      sb.from('event_checklist_templates').select('id, name, items').order('name'),
    ]);
    if (tasks.error) throw tasks.error;
    if (tpl.error) throw tpl.error;
    return NextResponse.json({ ok: true, tasks: tasks.data || [], templates: tpl.data || [] });
  } catch (e) {
    return routeError(e);
  }
}

export async function POST(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireModulePermission(req, 'events', 'edit');
    const b = (await req.json().catch(() => ({}))) as Record<string, any>;
    const sb = getServerSupabase();
    const action = String(b.action || '');
    const id = isUuid(b.id) ? b.id : null;
    const eventId = isUuid(b.event_id) ? b.event_id : null;
    if (action === 'load_template') {
      if (!eventId || !isUuid(b.template_id)) return badRequest('INVALID_INPUT');
      const t = await sb.from('event_checklist_templates').select('items').eq('id', b.template_id).maybeSingle();
      if (t.error) throw t.error;
      const items: string[] = Array.isArray(t.data?.items) ? (t.data!.items as unknown[]).map(String) : [];
      const start = await sb.from('event_checklists').select('sort_order').eq('event_id', eventId).order('sort_order', { ascending: false }).limit(1);
      const base = (start.data?.[0]?.sort_order ?? -1) + 1;
      if (items.length) {
        const r = await sb.from('event_checklists').insert(items.map((title, i) => ({ event_id: eventId, title: title.slice(0, 200), sort_order: base + i })));
        if (r.error) throw r.error;
      }
    } else if (action === 'add' || action === 'update') {
      const title = String(b.title ?? '').trim().slice(0, 200);
      if (!title) return badRequest('INVALID_INPUT');
      const row = { title, assignee: String(b.assignee ?? '').trim().slice(0, 120) || null, due_date: isDate(b.due_date) ? b.due_date : null };
      const prev = action === 'update' && id ? await sb.from('event_checklists').select('assignee').eq('id', id).maybeSingle() : null;
      const r =
        action === 'update' && id
          ? await sb.from('event_checklists').update(row).eq('id', id).select('id, event_id').maybeSingle()
          : eventId
            ? await sb.from('event_checklists').insert({ ...row, event_id: eventId, sort_order: 1000 }).select('id, event_id').maybeSingle()
            : { error: new Error('INVALID_ID'), data: null };
      if (r.error) throw r.error;
      // Nově přiřazený řešitel dostane notifikaci (jen při změně řešitele).
      const taskId = (r.data as { id?: string } | null)?.id;
      if (taskId && row.assignee && row.assignee !== (prev?.data as { assignee?: string | null } | null)?.assignee) {
        const uid = await resolveUserIdByAssignee(row.assignee);
        if (uid) {
          const evId = (r.data as { event_id?: string }).event_id;
          const ev = evId ? await sb.from('events').select('title').eq('id', evId).maybeSingle() : null;
          await createNotification({
            userId: uid,
            type: 'checklist_due',
            title: `Nový úkol: ${title}`,
            body: [ev?.data?.title ? `Akce: ${ev.data.title}` : '', row.due_date ? `termín ${row.due_date}` : ''].filter(Boolean).join(' · '),
            linkUrl: '/cs/admin/dashboard#events',
            dedupeKey: `checklist_assign:${taskId}:${uid}`,
          });
        }
      }
    } else if (action === 'toggle') {
      if (!id) return badRequest('INVALID_ID');
      const r = await sb.from('event_checklists').update({ done: !!b.done }).eq('id', id);
      if (r.error) throw r.error;
    } else if (action === 'delete') {
      if (!id) return badRequest('INVALID_ID');
      const r = await sb.from('event_checklists').delete().eq('id', id);
      if (r.error) throw r.error;
    } else return badRequest('INVALID_ACTION');
    await writeAdminAudit({ adminEmail: user.email, action: `EVENT_CHECKLIST:${action}`, targetId: id || eventId || '' });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return routeError(e);
  }
}
