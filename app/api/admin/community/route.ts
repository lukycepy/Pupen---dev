import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { anonymizedGroups } from '@/lib/analytics';
import { CERT_KINDS, PAGE_KINDS, parseMemberCsv } from '@/lib/community';
import { linkApplication, mailApplication } from '@/lib/community-server';
import { csvCell } from '@/lib/inventory';
import { hasModulePermission } from '@/lib/rbac';
import { getServerSupabase } from '@/lib/supabase-server';
import { TEAM_KEYS } from '@/lib/teams';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'community', 'view');
    const db = getServerSupabase();
    // Osobní údaje členů vidí jen ten, kdo smí i do evidence členů.
    const personal = hasModulePermission(ctx.profile, 'members', 'view');
    const profiles = await db.from('profiles').select('id, full_name, email, is_member, membership_status, study_year, study_program, faculty').or('is_member.eq.true,membership_status.not.is.null').limit(5000);
    if (profiles.error) throw profiles.error;

    if (new URL(req.url).searchParams.get('export') === 'stats') {
      const members = profiles.data.filter((p) => p.is_member);
      const rows: unknown[][] = [['skupina', 'hodnota', 'pocet'], ['celkem', 'clenu', members.length]];
      for (const [name, key] of [['fakulta', 'faculty'], ['program', 'study_program'], ['rocnik', 'study_year']] as const) {
        for (const g of anonymizedGroups(members.map((m) => String(m[key] ?? '—')))) rows.push([name, g.label === '*' ? 'ostatni' : g.label, g.count]);
      }
      return new NextResponse(`﻿${rows.map((r) => r.map(csvCell).join(';')).join('\r\n')}`, { headers: { ...NO_STORE_HEADERS, 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="clenove-statistika.csv"' } });
    }

    const read = async (q: PromiseLike<{ data: unknown[] | null; error: unknown }>) => {
      const r = await q;
      if (r.error) throw r.error;
      return r.data ?? [];
    };
    const [applications, fees, hours, certs, requests, goals, pages, prefs] = await Promise.all([
      personal ? read(db.from('member_applications').select('*').order('created_at', { ascending: false }).limit(300)) : [],
      personal ? read(db.from('member_fees').select('id, user_id, period, amount, status, due_on, paid_on').order('period', { ascending: false }).limit(3000)) : [],
      personal ? read(db.from('member_hours').select('id, user_id, worked_on, hours, note, approved').order('approved').order('worked_on', { ascending: false }).limit(300)) : [],
      personal ? read(db.from('member_certs').select('id, user_id, kind, label, valid_until, verified').order('verified').limit(1000)) : [],
      read(db.from('member_requests').select('id, user_id, kind, title, body, status, reply').order('created_at', { ascending: false }).limit(200)),
      read(db.from('team_goals').select('*').order('due_on')),
      read(db.from('community_pages').select('*').order('kind').order('position')),
      personal ? read(db.from('member_prefs').select('user_id, buddy_id').not('buddy_id', 'is', null)) : [],
    ]);
    return NextResponse.json(
      {
        personal,
        // Možný duplicitní záznam (MEM-044): stejný e-mail nebo jméno už v evidenci je.
        applications: (applications as { email: string; full_name: string; linked_at: string | null }[]).map((a) => ({ ...a, duplicate: !a.linked_at && profiles.data.some((p) => String(p.email).toLowerCase() === a.email.toLowerCase() || String(p.full_name ?? '').toLowerCase() === a.full_name.toLowerCase()) })),
        fees, hours, certs, requests, goals, pages, buddies: prefs, people: profiles.data.map((p) => ({ id: p.id, name: p.full_name || (personal ? p.email : '—'), member: p.is_member })) },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return authErrorResponse(error, 'admin/community');
  }
}

const date = z.string().date().nullable();
const TABLES = {
  fees: { table: 'member_fees', personal: true, row: z.object({ user_id: uuidSchema, period: z.string().trim().min(1).max(20), amount: z.number().min(0).max(100000), status: z.enum(['unpaid', 'paid', 'exempt']), due_on: date }) },
  hours: { table: 'member_hours', personal: true, row: z.object({ user_id: uuidSchema, worked_on: z.string().date(), hours: z.number().min(0.5).max(24), note: z.string().max(300), approved: z.boolean() }) },
  certs: { table: 'member_certs', personal: true, row: z.object({ user_id: uuidSchema, kind: z.enum(CERT_KINDS), label: z.string().max(120), valid_until: date, verified: z.boolean() }) },
  requests: { table: 'member_requests', personal: false, row: z.object({ status: z.enum(['new', 'accepted', 'rejected']), reply: z.string().max(500) }) },
  goals: { table: 'team_goals', personal: false, row: z.object({ team: z.enum(TEAM_KEYS), title: z.string().trim().min(1).max(200), due_on: date, done: z.boolean() }) },
  pages: { table: 'community_pages', personal: false, row: z.object({ kind: z.enum(PAGE_KINDS), title: z.string().trim().min(1).max(160), body: z.string().max(8000), position: z.number().int().min(0).max(999) }) },
} as const;

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('save'), kind: z.enum(['fees', 'hours', 'certs', 'requests', 'goals', 'pages']), id: uuidSchema.optional(), row: z.record(z.string(), z.unknown()) }),
  z.object({ action: z.literal('delete'), kind: z.enum(['fees', 'hours', 'certs', 'requests', 'goals', 'pages']), id: uuidSchema }),
  z.object({ action: z.literal('fees_all'), period: z.string().trim().min(1).max(20), amount: z.number().min(0).max(100000), due_on: date }),
  z.object({ action: z.literal('decide'), id: uuidSchema, status: z.enum(['approved', 'rejected', 'info']), note: z.string().max(1000) }),
  z.object({ action: z.literal('buddy'), user_id: uuidSchema, buddy_id: uuidSchema.nullable() }),
  z.object({ action: z.literal('import'), csv: z.string().max(200_000), apply: z.boolean() }),
]);

export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'community', 'edit');
    const parsed = schema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid', 400);
    const b = parsed.data;
    const personal = b.action === 'save' || b.action === 'delete' ? TABLES[b.kind].personal : true;
    if (personal && !hasModulePermission(ctx.profile, 'members', 'edit')) return jsonError('forbidden', 403);
    const db = getServerSupabase();
    let extra: Record<string, unknown> = {};
    const run = async (q: PromiseLike<{ error: unknown }>) => {
      const { error } = await q;
      if (error) throw error;
    };

    if (b.action === 'save') {
      const spec = TABLES[b.kind];
      const row = spec.row.safeParse(b.row);
      if (!row.success || (b.kind === 'requests' && !b.id)) return jsonError('invalid', 400);
      const values = b.kind === 'fees' ? { ...row.data, paid_on: (row.data as { status: string }).status === 'paid' ? new Date().toISOString().slice(0, 10) : null } : row.data;
      await run(b.id ? db.from(spec.table).update(values).eq('id', b.id) : db.from(spec.table).insert(values));
    } else if (b.action === 'delete') await run(db.from(TABLES[b.kind].table).delete().eq('id', b.id));
    else if (b.action === 'fees_all') {
      const members = await db.from('profiles').select('id').eq('is_member', true).limit(5000);
      if (members.error) throw members.error;
      await run(db.from('member_fees').upsert((members.data ?? []).map((m) => ({ user_id: m.id, period: b.period, amount: b.amount, due_on: b.due_on })), { onConflict: 'user_id,period', ignoreDuplicates: true }));
      extra = { count: members.data?.length ?? 0 };
    } else if (b.action === 'decide') {
      const res = await db.from('member_applications').update({ status: b.status, admin_note: b.note, decided_at: b.status === 'info' ? null : new Date().toISOString() }).eq('id', b.id).in('status', ['new', 'info']).select('id, email, full_name, study_program, lang').maybeSingle();
      if (res.error) throw res.error;
      if (!res.data) return jsonError('conflict', 409);
      const app = res.data as { id: string; email: string; full_name: string; study_program: string; lang: string };
      const linked = b.status === 'approved' && (await linkApplication(app));
      // Bez účtu pozveme k registraci, členství se přiřadí po ověření e-mailu (cron).
      await mailApplication(b.status, { ...app, admin_note: b.note });
      extra = { linked };
    } else if (b.action === 'buddy') {
      if (b.user_id === b.buddy_id) return jsonError('invalid', 400);
      await run(db.from('member_prefs').upsert({ user_id: b.user_id, buddy_id: b.buddy_id }, { onConflict: 'user_id' }));
    } else {
      const result = parseMemberCsv(b.csv);
      const existing = new Set<string>();
      const all = await db.from('profiles').select('email, is_member').limit(10000);
      for (const p of all.data ?? []) if (p.is_member) existing.add(String(p.email).toLowerCase());
      const fresh = result.rows.filter((r) => !existing.has(r.email));
      if (b.apply) {
        for (const r of fresh) {
          const ins = await db.from('member_applications').insert({ full_name: r.full_name, email: r.email, study_program: r.study_program, status: 'approved', admin_note: 'import CSV', decided_at: new Date().toISOString() }).select('id, email, study_program').single();
          if (ins.error) throw ins.error;
          await linkApplication(ins.data as { id: string; email: string; study_program: string });
        }
      }
      extra = { valid: fresh.length, members: result.rows.length - fresh.length, invalid: result.invalid, duplicates: result.duplicates };
    }
    // Do auditu jen typ akce, bez CSV a textů s osobními údaji.
    await logAdminAction(ctx, { action: `community.${b.action}`, targetType: 'community', details: 'kind' in b ? { kind: b.kind } : extra });
    return NextResponse.json({ ok: true, ...extra }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/community');
  }
}
