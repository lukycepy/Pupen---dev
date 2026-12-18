import { randomInt, randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import sharp from 'sharp';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { TEMPLATE_KEYS, mentions } from '@/lib/admin-tools';
import { notify } from '@/lib/admin-tools-server';
import { fmt } from '@/lib/format';
import { getDictionary, invalidateDictionaryCache } from '@/lib/get-dictionary';
import { sendMail } from '@/lib/mailer';
import { getServerSupabase } from '@/lib/supabase-server';
import { buildZip } from '@/lib/zip';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MEDIA = 'public-assets';
const ARCHIVE = ['events', 'articles', 'public_documents', 'faq_items', 'meetings', 'tasks', 'handover_items', 'grant_applications', 'roadmap_items', 'partner_orgs'] as const;
const isAdmin = (role: string) => role === 'admin' || role === 'superadmin';

async function listMedia() {
  const storage = getServerSupabase().storage.from(MEDIA);
  const root = await storage.list('', { limit: 100 });
  const out: { path: string; url: string }[] = [];
  for (const entry of root.data ?? []) {
    const files = entry.id ? [entry.name] : ((await storage.list(entry.name, { limit: 100, sortBy: { column: 'created_at', order: 'desc' } })).data ?? []).filter((f) => f.id).map((f) => `${entry.name}/${f.name}`);
    for (const path of files) if (/\.(jpe?g|png|webp)$/i.test(path) && out.length < 200) out.push({ path, url: storage.getPublicUrl(path).data.publicUrl });
  }
  return out;
}

export async function GET(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'admintools', 'view');
    const db = getServerSupabase();
    const url = new URL(req.url);
    const want = url.searchParams.get('export');
    if (want === 'archive') {
      // Archiv obsahuje interní zápisy a úkoly, proto jen admin a superadmin (ADM-049).
      if (!isAdmin(ctx.profile.role)) return jsonError('forbidden', 403);
      const files = [];
      for (const table of ARCHIVE) {
        const { data, error } = await db.from(table).select('*').limit(10000);
        if (!error) files.push({ name: `${table}.json`, data: Buffer.from(JSON.stringify(data, null, 2)) });
      }
      await logAdminAction(ctx, { action: 'admintools.archive', targetType: 'admintools', details: { tables: files.length } });
      return new NextResponse(new Uint8Array(buildZip(files)), { headers: { ...NO_STORE_HEADERS, 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="pupen-archiv.zip"' } });
    }
    const shot = url.searchParams.get('screenshot');
    if (shot) {
      if (!/^[0-9a-f-]{36}\.png$/.test(shot)) return jsonError('not_found', 404);
      const file = await db.storage.from('bug-screenshots').download(shot);
      return file.error ? jsonError('not_found', 404) : new NextResponse(file.data, { headers: { ...NO_STORE_HEADERS, 'Content-Type': 'image/png' } });
    }
    if (url.searchParams.get('media')) return NextResponse.json({ media: await listMedia() }, { headers: NO_STORE_HEADERS });

    const q = async (p: PromiseLike<{ data: unknown; error: unknown }>) => {
      const r = await p;
      if (r.error) throw r.error;
      return r.data ?? [];
    };
    // Kontaktní zprávy obsahují osobní údaje: jen s oprávněním k obsahu webu (admin/superadmin).
    const personal = isAdmin(ctx.profile.role);
    const [redirects, handover, meetings, meetingTasks, votes, templates, emails, outbox, texts, nav, grants, comments, bugs, roadmap, rvotes, draws, messages, events, staff, usage] = await Promise.all([
      q(db.from('redirects').select('*').order('slug')),
      q(db.from('handover_items').select('*').order('role').order('position')),
      q(db.from('meetings').select('*').order('starts_on', { ascending: false }).limit(50)),
      q(db.from('meeting_tasks').select('*').order('created_at').limit(2000)),
      q(db.from('meeting_votes').select('meeting_id, point, user_id, vote').limit(5000)),
      q(db.from('email_templates').select('*').order('key')),
      personal ? q(db.from('email_log').select('*').order('created_at', { ascending: false }).limit(100)) : [],
      personal ? q(db.from('mail_outbox').select('id, payload, attempts, next_at, last_error, created_at').order('created_at', { ascending: false }).limit(100)) : [],
      q(db.from('ui_texts').select('*').order('key')),
      q(db.from('nav_links').select('*').order('position')),
      q(db.from('grant_applications').select('*').order('deadline')),
      q(db.from('admin_comments').select('*').order('created_at', { ascending: false }).limit(300)),
      q(db.from('bug_reports').select('*').order('created_at', { ascending: false }).limit(100)),
      q(db.from('roadmap_items').select('id, title_cs, status').neq('status', 'done').limit(200)),
      q(db.from('roadmap_votes').select('item_id, user_id').limit(5000)),
      q(db.from('draws').select('*').order('drawn_at', { ascending: false }).limit(30)),
      personal ? q(db.from('contact_messages').select('id, topic, name, email, message, status, assignee, internal_note, created_at').order('created_at', { ascending: false }).limit(200)) : [],
      q(db.from('events').select('id, title_cs').is('deleted_at', null).order('starts_at', { ascending: false }).limit(100)),
      q(db.from('profiles').select('id, full_name, username').in('role', ['moderator', 'admin', 'superadmin']).eq('is_active', true)),
      q(db.rpc('admin_usage')),
    ]);
    return NextResponse.json({ me: ctx.user.id, personal, redirects, handover, meetings, meetingTasks, votes, templates, emails, outbox: (outbox as { id: string; payload: { to?: string[]; subject?: string }; attempts: number; next_at: string; last_error: string }[]).map((o) => ({ id: o.id, to: (o.payload?.to ?? []).join(', '), subject: o.payload?.subject ?? '', attempts: o.attempts, next_at: o.next_at, last_error: o.last_error })), texts, nav, grants, comments, bugs, roadmap, rvotes, draws, messages, events, staff, usage }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/tools');
  }
}

const text = (max: number) => z.string().trim().max(max);
const link = z.string().trim().max(500).regex(/^(https:\/\/|\/(?!\/))/);
const TABLES = {
  redirects: z.object({ slug: z.string().regex(/^[a-z0-9-]{2,60}$/), target: link, active: z.boolean() }),
  handover_items: z.object({ role: text(80).min(1), title: text(200).min(1), done: z.boolean(), position: z.number().int().min(0).max(999) }),
  meeting_tasks: z.object({ meeting_id: uuidSchema, text: text(300).min(1), assignee: uuidSchema.nullable(), due_on: z.string().date().nullable(), done: z.boolean() }),
  meetings: z.object({ title: text(160).min(1), starts_on: z.string().date(), place: text(160), points: text(4000), minutes: text(20000), attendees: z.array(uuidSchema).max(50), kind: z.enum(['committee', 'general']).optional(), decisions: text(8000).optional(), absent: text(500).optional(), visibility: z.enum(['leadership', 'members']).optional(), published: z.boolean().optional() }),
  email_templates: z.object({ key: z.enum(TEMPLATE_KEYS), lang: z.enum(['cs', 'en']), subject: text(200), body: text(4000) }),
  ui_texts: z.object({ lang: z.enum(['cs', 'en']), key: z.string().regex(/^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+){1,5}$/).max(120), value: text(2000).min(1) }),
  nav_links: z.object({ label_cs: text(40).min(1), label_en: text(40), href: link, position: z.number().int().min(0).max(999), active: z.boolean() }),
  grant_applications: z.object({ title: text(160).min(1), provider: text(120), deadline: z.string().date().nullable(), amount: z.number().min(0).max(1e9), status: z.enum(['idea', 'writing', 'submitted', 'granted', 'rejected', 'settled']), note: text(2000) }),
} as const;
const table = z.enum(['redirects', 'handover_items', 'meetings', 'meeting_tasks', 'email_templates', 'ui_texts', 'nav_links', 'grant_applications']);

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('save'), table, id: uuidSchema.optional(), row: z.record(z.string(), z.unknown()) }),
  z.object({ action: z.literal('delete'), table: z.enum([...table.options, 'admin_comments']), id: uuidSchema }),
  z.object({ action: z.literal('comment'), entity_type: z.enum(['event', 'message', 'meeting']), entity_id: uuidSchema, body: text(2000).min(1) }),
  z.object({ action: z.literal('ticket'), id: uuidSchema, status: z.enum(['new', 'in_progress', 'resolved']), assignee: uuidSchema.nullable(), internal_note: text(2000) }),
  z.object({ action: z.literal('meeting_vote'), meeting_id: uuidSchema, point: z.number().int().min(0).max(99), vote: z.enum(['yes', 'no', 'abstain']) }),
  z.object({ action: z.literal('roadmap_vote'), item_id: uuidSchema, on: z.boolean() }),
  z.object({ action: z.literal('bug_resolve'), id: uuidSchema }),
  z.object({ action: z.literal('outbox_retry'), id: z.string().uuid() }),
  z.object({ action: z.literal('outbox_delete'), id: z.string().uuid() }),
  z.object({ action: z.literal('test_mail'), key: z.enum(TEMPLATE_KEYS), lang: z.enum(['cs', 'en']) }),
  z.object({ action: z.literal('draw'), title: text(120).min(1), source: z.enum(['members', 'event']), event_id: uuidSchema.optional(), count: z.number().int().min(1).max(20) }),
  z.object({ action: z.literal('crop'), path: z.string().regex(/^[\w/.-]{1,200}$/).refine((p) => !p.includes('..')), ratio: z.enum(['1:1', '16:9', '4:5']) }),
]);

export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'admintools', 'edit');
    const parsed = schema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid', 400);
    const b = parsed.data;
    const db = getServerSupabase();
    const run = async (p: PromiseLike<{ error: { code?: string } | null }>) => {
      const { error } = await p;
      if (error) throw error;
    };
    // Texty webu, šablony, menu, přesměrování a tikety mění jen admin a superadmin.
    const sensitive = b.action === 'ticket' || b.action === 'test_mail' || b.action === 'outbox_retry' || b.action === 'outbox_delete' || b.action === 'draw' || ((b.action === 'save' || b.action === 'delete') && ['redirects', 'email_templates', 'ui_texts', 'nav_links'].includes(b.table));
    if (sensitive && !isAdmin(ctx.profile.role)) return jsonError('forbidden', 403);
    let extra: Record<string, unknown> = {};

    if (b.action === 'save') {
      const row = TABLES[b.table].safeParse(b.row);
      if (!row.success) return jsonError('invalid', 400);
      const data = b.table === 'meeting_tasks' ? { ...row.data, done_at: (row.data as { done?: boolean }).done ? new Date().toISOString() : null } : row.data;
      const res = await (b.id ? db.from(b.table).update(data).eq('id', b.id) : db.from(b.table).insert(data));
      if (res.error) return jsonError(res.error.code === '23505' ? 'conflict' : 'server_error', res.error.code === '23505' ? 409 : 500);
      if (b.table === 'ui_texts') invalidateDictionaryCache();
    } else if (b.action === 'delete') {
      let q = db.from(b.table).delete().eq('id', b.id);
      // Cizí komentář smí smazat jen admin.
      if (b.table === 'admin_comments' && !isAdmin(ctx.profile.role)) q = q.eq('author_id', ctx.user.id);
      await run(q);
      if (b.table === 'ui_texts') invalidateDictionaryCache();
    } else if (b.action === 'comment') {
      await run(db.from('admin_comments').insert({ entity_type: b.entity_type, entity_id: b.entity_id, author_id: ctx.user.id, body: b.body }));
      const names = mentions(b.body);
      if (names.length) {
        const staff = await db.from('profiles').select('id, username').in('role', ['moderator', 'admin', 'superadmin']).eq('is_active', true);
        await notify((staff.data ?? []).filter((s) => names.includes(String(s.username ?? '').toLowerCase())).map((s) => s.id as string), `${ctx.profile.full_name || ctx.profile.email} tě zmínil(a) v komentáři`, '/cs/admin');
      }
    } else if (b.action === 'ticket') {
      await run(db.from('contact_messages').update({ status: b.status, assignee: b.assignee, internal_note: b.internal_note, handled_by: ctx.user.id }).eq('id', b.id));
      if (b.assignee && b.assignee !== ctx.user.id) await notify([b.assignee], 'Byla ti přidělena zpráva z webu', '/cs/admin');
    } else if (b.action === 'meeting_vote') await run(db.from('meeting_votes').upsert({ meeting_id: b.meeting_id, point: b.point, user_id: ctx.user.id, vote: b.vote }));
    else if (b.action === 'roadmap_vote') await run(b.on ? db.from('roadmap_votes').upsert({ item_id: b.item_id, user_id: ctx.user.id }) : db.from('roadmap_votes').delete().eq('item_id', b.item_id).eq('user_id', ctx.user.id));
    else if (b.action === 'bug_resolve') await run(db.from('bug_reports').update({ resolved: true }).eq('id', b.id));
    else if (b.action === 'outbox_retry') await run(db.from('mail_outbox').update({ next_at: new Date().toISOString(), attempts: 0 }).eq('id', b.id));
    else if (b.action === 'outbox_delete') await run(db.from('mail_outbox').delete().eq('id', b.id));
    else if (b.action === 'test_mail') {
      const row = await db.from('email_templates').select('subject, body').eq('key', b.key).eq('lang', b.lang).maybeSingle();
      const [group, kind] = b.key.split('.');
      const dict = await getDictionary(b.lang);
      const defaults = group === 'ticket'
        ? { subject: (dict.ticketEmails.subject as Record<string, string>)[kind], body: (dict.ticketEmails.intro as Record<string, string>)[kind] }
        : { subject: (dict.communityPage.mail.subject as Record<string, string>)[kind], body: (dict.communityPage.mail.body as Record<string, string>)[kind] };
      const sample = { title: 'Testovací akce', name: ctx.profile.full_name || 'Test', note: '—', url: '/' };
      // Jen na vlastní adresu přihlášeného (ADM-024).
      await sendMail({ to: [ctx.profile.email!], subject: fmt(row.data?.subject || defaults.subject, sample), text: fmt(row.data?.body || defaults.body, sample) });
    } else if (b.action === 'draw') {
      let pool: string[] = [];
      if (b.source === 'members') {
        const m = await db.from('profiles').select('full_name').eq('is_member', true).limit(5000);
        pool = (m.data ?? []).map((p) => String(p.full_name ?? '')).filter(Boolean);
      } else {
        if (!b.event_id) return jsonError('invalid', 400);
        const r = await db.from('event_registrations').select('full_name').eq('event_id', b.event_id).eq('status', 'confirmed').is('anonymized_at', null).limit(5000);
        pool = (r.data ?? []).map((x) => x.full_name as string);
      }
      if (!pool.length) return jsonError('invalid', 400);
      const winners: string[] = [];
      const rest = [...pool];
      while (winners.length < Math.min(b.count, pool.length)) winners.push(...rest.splice(randomInt(rest.length), 1));
      await run(db.from('draws').insert({ title: b.title, source: b.source, entrants: pool.length, winners, drawn_by: ctx.user.id }));
      extra = { winners };
    } else if (b.action === 'crop') {
      const storage = db.storage.from(MEDIA);
      const file = await storage.download(b.path);
      if (file.error) return jsonError('not_found', 404);
      const [w, h] = b.ratio.split(':').map(Number);
      const image = await sharp(Buffer.from(await file.data.arrayBuffer())).resize({ width: 1600, height: Math.round((1600 * h) / w), fit: 'cover' }).webp({ quality: 85 }).toBuffer();
      const up = await storage.upload(`orezy/${randomUUID()}.webp`, image, { contentType: 'image/webp' });
      if (up.error) throw up.error;
    }
    // Do auditu jen typ akce a tabulka, bez textů a jmen.
    await logAdminAction(ctx, { action: `admintools.${b.action}`, targetType: 'admintools', details: 'table' in b ? { table: b.table } : {} });
    return NextResponse.json({ ok: true, ...extra }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/tools');
  }
}
