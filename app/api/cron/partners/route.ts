import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, jsonError, logSystemAction } from '@/lib/auth';
import { addDays, todayPrague } from '@/lib/calendar';
import { acquireCronLock, cronAuthorized, inBatches, recordCronRun } from '@/lib/cron';
import { fmt } from '@/lib/format';
import { getDictionary } from '@/lib/get-dictionary';
import { sendMail } from '@/lib/mailer';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Line = { owner: string | null; text: string };

/**
 * Denně ráno (Bearer CRON_SECRET): ADM-030 follow-upy, které dnes nastaly, a AUT-018 smlouvy, které končí
 * do `renewal_notice_days`. E-mail dostane zodpovědná osoba organizace; bez ní všichni s partners/edit.
 * Každá položka se připomene jednou (followup_reminded_on / reminded_on).
 */
export async function POST(req: Request) {
  if (!cronAuthorized(req)) return jsonError('unauthorized', 401);
  if (!(await acquireCronLock(req))) return new Response(JSON.stringify({ skipped: 'locked' }), { status: 202, headers: { 'Content-Type': 'application/json' } });
  const supabase = getServerSupabase();
  const today = todayPrague();
  const result = { followups: 0, contracts: 0, emails: 0 };
  try {
    const t = (await getDictionary('cs')).admin.partners.emails;
    const lines: Line[] = [];

    const { data: orgs, error: orgError } = await supabase
      .from('partner_orgs')
      .select('id, name, owner_id, next_followup_on, followup_note')
      .lte('next_followup_on', today)
      .is('followup_reminded_on', null)
      .limit(500);
    if (orgError) throw orgError;
    for (const o of orgs ?? []) lines.push({ owner: o.owner_id as string | null, text: fmt(t.followupLine, { name: o.name, date: o.next_followup_on, note: o.followup_note || '—' }) });

    const { data: contracts, error: cError } = await supabase
      .from('partner_contracts')
      .select('id, title, ends_on, renewal_notice_days, partner_orgs!inner(name, owner_id)')
      .is('reminded_on', null)
      .not('ends_on', 'is', null)
      .gte('ends_on', addDays(today, -30))
      .lte('ends_on', addDays(today, 365))
      .limit(500);
    if (cError) throw cError;
    const dueContracts = (contracts ?? []).filter((c) => (c.ends_on as string) <= addDays(today, Number(c.renewal_notice_days)));
    for (const c of dueContracts) {
      const org = (Array.isArray(c.partner_orgs) ? c.partner_orgs[0] : c.partner_orgs) as { name: string; owner_id: string | null };
      lines.push({ owner: org.owner_id, text: fmt(t.contractLine, { name: org.name, title: c.title, date: c.ends_on }) });
    }

    if (lines.length) {
      const { data: profiles, error: pError } = await supabase.from('profiles').select('id, email, role, module_permissions, is_active').eq('is_active', true).in('role', ['admin', 'superadmin', 'moderator']);
      if (pError) throw pError;
      const fallback = (profiles ?? [])
        .filter((p) => p.role === 'superadmin' || (p.module_permissions as Record<string, string> | null)?.partners === 'edit')
        .map((p) => p.email as string | null)
        .filter((e): e is string => !!e);
      const emailOf = new Map((profiles ?? []).map((p) => [p.id as string, p.email as string | null]));
      const byEmail = new Map<string, string[]>();
      for (const l of lines) {
        const targets = l.owner && emailOf.get(l.owner) ? [emailOf.get(l.owner) as string] : fallback;
        for (const e of targets) byEmail.set(e, [...(byEmail.get(e) ?? []), l.text]);
      }
      const link = `${getPublicBaseUrl()}/cs/admin?tab=partners`;
      await inBatches([...byEmail.entries()], 5, 1000, async ([email, list]) => {
        try {
          await sendMail({ to: [email], subject: fmt(t.subject, { count: list.length }), text: fmt(t.text, { list: list.map((x) => `• ${x}`).join('\n'), link }), allowDirect: true });
          result.emails += 1;
        } catch (mailError) {
          console.error('[cron/partners] e-mail:', mailError instanceof Error ? mailError.message : mailError);
        }
      });
    }

    if (orgs?.length) {
      const { error } = await supabase.from('partner_orgs').update({ followup_reminded_on: today }).in('id', orgs.map((o) => o.id));
      if (error) throw error;
    }
    if (dueContracts.length) {
      const { error } = await supabase.from('partner_contracts').update({ reminded_on: today }).in('id', dueContracts.map((c) => c.id));
      if (error) throw error;
    }
    result.followups = orgs?.length ?? 0;
    result.contracts = dueContracts.length;
    if (result.followups || result.contracts) await logSystemAction({ action: 'partner.reminders_sent', targetType: 'partner', details: result });
    await recordCronRun('partners', true, result);
    return NextResponse.json({ ok: true, ...result }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[cron/partners]', error instanceof Error ? error.message : error);
    await recordCronRun('partners', false, result);
    return jsonError('server_error', 500);
  }
}
