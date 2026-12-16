import { authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { fmt } from '@/lib/format';
import { getDictionary } from '@/lib/get-dictionary';
import { sendMail } from '@/lib/mailer';
import type { Template } from '@/lib/office';
import { renderBadges, renderFlyers, renderPdf } from '@/lib/office-pdf';
import { protectPdf } from '@/lib/pdf-tools';
import { composePdf, issueDocument, loadSigner, pdfResponse, verifyUrl } from '@/lib/office-server';
import { getServerSupabase } from '@/lib/supabase-server';
import { buildZip } from '@/lib/zip';
import { passwordSchema, pdfSchema } from '../schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const png = (data?: string) => (data ? Buffer.from(data.slice(data.indexOf(',') + 1), 'base64') : null);
const czDate = (d: string) => new Date(d).toLocaleDateString('cs-CZ', { timeZone: 'Europe/Prague' });

/** Všechny generované PDF. Náhled nic neukládá; vystavení přidělí číslo a archivuje. */
export async function POST(req: Request) {
  try {
    await requireModulePermission(req, 'office', 'view');
    // Volitelné heslo (DOC-038) platí pro všechny typy, proto se ověřuje zvlášť od zbytku požadavku.
    const raw = await readJson(req);
    const { password, ...rest } = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const parsed = pdfSchema.safeParse(rest);
    if (!parsed.success || (password !== undefined && !passwordSchema.safeParse(password).success)) return jsonError('invalid_input', 400);
    const lock = async (pdf: Buffer) => (password ? protectPdf(pdf, password as string) : pdf);
    const respond = async (pdf: Buffer, name: string, inline = false) => pdfResponse(await lock(pdf), name, 'application/pdf', inline);
    const body = parsed.data;
    const ctx = await requireModulePermission(req, 'office', body.type === 'preview' ? 'view' : 'edit');
    const db = getServerSupabase();
    const t = (await getDictionary('cs')).officePage.pdf;

    // Razítko a podpis smí přiložit jen oprávněná osoba (DOC-016).
    if ('stamp' in body && body.stamp) {
      const signer = await loadSigner();
      if (ctx.profile.role !== 'superadmin' && !signer.allowed.includes(ctx.user.id)) return jsonError('forbidden', 403);
    }
    const template = async (key: string) => {
      const { data, error } = await db.from('doc_templates').select('*').eq('key', key).maybeSingle();
      if (error) throw error;
      return data as Template | null;
    };
    const audit = (targetId: string) => logAdminAction(ctx, { action: `office.${body.type}`, targetType: 'office', targetId });

    switch (body.type) {
      case 'preview': {
        const tpl = await template(body.template);
        if (!tpl) return jsonError('not_found', 404);
        const { pdf } = await composePdf({ template: tpl, lang: body.lang, values: body.values, stamp: body.stamp });
        return respond(pdf, 'nahled.pdf', true);
      }
      case 'issue': {
        const tpl = await template(body.template);
        if (!tpl) return jsonError('not_found', 404);
        const { issued, pdf } = await issueDocument({ template: tpl, lang: body.lang, values: body.values, stamp: body.stamp, userId: body.user_id, drawnSignature: png(body.signature), createdBy: ctx.user.id });
        await audit(issued.id);
        return respond(pdf, `${issued.number}.pdf`);
      }
      case 'bulk': {
        // Certifikáty všem, kdo na akci opravdu byli (DOC-005).
        const tpl = await template(body.template);
        const event = await db.from('events').select('title_cs, title_en').eq('id', body.event_id).maybeSingle();
        if (!tpl || !event.data) return jsonError('not_found', 404);
        const people = await db.from('event_registrations').select('user_id, full_name, email').eq('event_id', body.event_id).eq('status', 'confirmed').not('checked_in_at', 'is', null).is('anonymized_at', null).limit(150);
        if (people.error) throw people.error;
        if (!people.data.length) return jsonError('no_recipients', 409);
        const akce = (body.lang === 'en' ? event.data.title_en : '') || event.data.title_cs;
        const files: { name: string; data: Buffer }[] = [];
        for (const person of people.data) {
          const { issued, pdf } = await issueDocument({ template: tpl, lang: body.lang, values: { ...body.values, jmeno: person.full_name as string, akce: akce as string }, stamp: body.stamp, userId: person.user_id as string | null, eventId: body.event_id, createdBy: ctx.user.id });
          files.push({ name: `${issued.number}.pdf`, data: await lock(pdf) });
          if (body.send && person.email) {
            await sendMail({ to: [person.email as string], subject: fmt(t.mailSubject, { title: issued.title }), text: fmt(t.mailText, { url: verifyUrl(issued.code, body.lang) }), attachments: [{ filename: `${issued.number}.pdf`, content: pdf, contentType: 'application/pdf' }] }).catch((e) => console.error('[office] e-mail:', e instanceof Error ? e.message : e));
          }
        }
        await audit(body.event_id);
        return pdfResponse(buildZip(files), 'certifikaty.zip', 'application/zip');
      }
      case 'badges':
        return respond(await renderBadges(body.people, body.heading), 'jmenovky.pdf');
      case 'flyer':
        return respond(await renderFlyers(body.title, body.text, body.url), 'letacky.pdf');
      case 'annual': {
        // Výroční zpráva a manažerský přehled s grafy přímo z databáze (DOC-015, DOC-026).
        const from = `${body.year}-01-01`;
        const to = `${body.year + 1}-01-01`;
        const [events, registrations, members, finance] = await Promise.all([
          db.from('events').select('title_cs, starts_at').gte('starts_at', from).lt('starts_at', to).not('status', 'in', '(draft,cancelled)').order('starts_at').limit(300),
          db.from('event_registrations').select('created_at, checked_in_at').gte('created_at', from).lt('created_at', to).eq('status', 'confirmed').limit(10000),
          db.from('profiles').select('id', { count: 'exact', head: true }).eq('is_member', true),
          db.from('fin_transactions').select('amount').gte('booked_on', from).lt('booked_on', to).limit(20000),
        ]);
        if (events.error) throw events.error;
        const months = (dates: string[]): [string, number][] => Array.from({ length: 12 }, (_, i) => [`${i + 1}/${body.year}`, dates.filter((d) => Number(d.slice(5, 7)) === i + 1).length]);
        const amounts = (finance.data ?? []).map((r) => Number(r.amount));
        const sum = (list: number[]) => Math.round(list.reduce((s, n) => s + n, 0));
        const bodyText = [
          `# ${t.annualSummary}`,
          fmt(t.annualEvents, { n: events.data.length }),
          fmt(t.annualPeople, { n: registrations.data?.length ?? 0, attended: registrations.data?.filter((r) => r.checked_in_at).length ?? 0 }),
          fmt(t.annualMembers, { n: members.count ?? 0 }),
          fmt(t.annualFinance, { income: sum(amounts.filter((n) => n > 0)), expense: sum(amounts.filter((n) => n < 0).map((n) => -n)) }),
          '',
          `# ${t.annualList}`,
          ...events.data.map((e) => `${czDate(e.starts_at as string)} – ${e.title_cs}`),
        ].join('\n');
        const pdf = await renderPdf({
          title: fmt(t.annualTitle, { year: body.year }), body: bodyText,
          chart: [{ title: t.chartEvents, rows: months(events.data.map((e) => e.starts_at as string)) }, { title: t.chartRegistrations, rows: months((registrations.data ?? []).map((r) => r.created_at as string)) }],
        });
        return respond(pdf, `vyrocni-zprava-${body.year}.pdf`);
      }
      case 'minutes': {
        const { data } = await db.from('doc_minutes').select('*').eq('id', body.id).maybeSingle();
        if (!data) return jsonError('not_found', 404);
        const items = data.items as { topic: string; discussion: string; decision: string; task: string; due: string | null }[];
        const text = [
          `${t.date}: ${czDate(data.meeting_date as string)}`,
          `${t.attendees}: ${data.attendees}`,
          ...items.flatMap((i, n) => ['', `# ${n + 1}. ${i.topic}`, i.discussion, i.decision ? `${t.decision}: ${i.decision}` : '', i.task ? `${t.task}: ${i.task}${i.due ? ` (${czDate(i.due)})` : ''}` : '']),
          '',
          `___ ${t.chair}`,
          `___ ${t.clerk}`,
        ].join('\n');
        return respond(await renderPdf({ title: data.title as string, body: text }), 'zapis.pdf');
      }
      case 'loan': {
        // Předávací protokol půjčovny s podpisem z tabletu (DOC-012, DOC-041).
        const loan = await db.from('inv_loans').select('borrower_name, starts_at, ends_at, note, deposit_czk, inv_loan_items(qty, condition_note, inv_items(name))').eq('id', body.id).maybeSingle();
        if (loan.error) throw loan.error;
        if (!loan.data) return jsonError('not_found', 404);
        const items = loan.data.inv_loan_items as unknown as { qty: number; condition_note: string; inv_items: { name: string } }[];
        const text = [
          `${t.borrower}: ${loan.data.borrower_name}`,
          `${t.term}: ${czDate(loan.data.starts_at as string)} – ${czDate(loan.data.ends_at as string)}`,
          `${t.deposit}: ${loan.data.deposit_czk} Kč`,
          loan.data.note as string,
          '',
          `| ${t.item} | ${t.qty} | ${t.condition} |`,
          ...items.map((i) => `| ${i.inv_items.name} | ${i.qty} | ${i.condition_note || ' '} |`),
          '',
          t.loanRules,
          '',
          `___ ${t.lender}`,
          `___ ${t.borrower}`,
        ].join('\n');
        await audit(body.id);
        return respond(await renderPdf({ title: t.loanTitle, body: text, drawnSignature: png(body.signature) }), 'predavaci-protokol.pdf');
      }
      case 'gift': {
        // Tiskový dárkový poukaz s kódem a věnováním (DOC-021).
        const { data } = await db.from('shop_codes').select('code, value, recipient, message, valid_until').eq('code', body.code).eq('kind', 'voucher').maybeSingle();
        if (!data) return jsonError('not_found', 404);
        const text = [`# ${data.value} Kč`, data.recipient as string, data.message as string, '', `# ${data.code}`, data.valid_until ? `${t.validUntil}: ${czDate(data.valid_until as string)}` : ''].join('\n');
        await audit(body.code);
        return respond(await renderPdf({ title: t.giftTitle, body: text }), `poukaz-${data.code}.pdf`);
      }
    }
  } catch (error) {
    return authErrorResponse(error, 'admin/office/pdf');
  }
}
