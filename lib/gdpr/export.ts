import { getServerSupabase } from '@/lib/supabase-server';
import { BRAND, BrandDocument, documentCode } from '@/lib/pdf/brandLayout';
import { listConsents } from '@/lib/gdpr/consents';

type Rows = Record<string, unknown>[];

/** Bezpečné načtení – chybějící tabulka/sloupec nesmí rozbít celý export. */
async function rows(q: PromiseLike<{ data: unknown; error: unknown }>): Promise<Rows> {
  try {
    const r = await q;
    return r.error ? [] : ((r.data as Rows) || []);
  } catch {
    return [];
  }
}

/** Sběr osobních dat VÝHRADNĚ pro předané `userId` (z ověřené session – ochrana proti IDOR). */
export async function collectPersonalData(userId: string, email: string | null) {
  const sb = getServerSupabase();
  const mail = String(email || '').toLowerCase();
  const byMail = (fn: () => PromiseLike<{ data: unknown; error: unknown }>) => (mail ? rows(fn()) : Promise.resolve([] as Rows));

  const profileRes = await sb.from('profiles').select('*').eq('id', userId).maybeSingle();
  const profile = (profileRes.data || null) as Record<string, unknown> | null;
  // Interní oprávnění a podpisy nejsou osobní údaje subjektu → do exportu jen relevantní pole.
  const profileOut = profile
    ? Object.fromEntries(Object.entries(profile).filter(([k]) => !k.startsWith('can_') && k !== 'permissions' && k !== 'admin_signature_data_url'))
    : null;

  const [rsvp, eventOrders, merchOrders, loans, applications, applicationsV2, badges, pollVotes, consents, consentLog, newsletter] = await Promise.all([
    byMail(() => sb.from('rsvp').select('id, created_at, event_id, name, email, status, attendees, price_total, currency, paid_at, cancelled_at, checked_in_at').eq('email', mail).order('created_at', { ascending: false }).limit(500)),
    byMail(() => sb.from('event_orders').select('id, created_at, event_id, buyer_name, buyer_email, status, total_amount, paid_amount, currency, variable_symbol, paid_at').eq('buyer_email', mail).order('created_at', { ascending: false }).limit(500)),
    rows(sb.from('merch_orders').select('id, created_at, customer_name, customer_email, status, total_czk, paid_amount, paid_at, picked_up_at, variable_symbol').eq('user_id', userId).order('created_at', { ascending: false }).limit(500)),
    rows(sb.from('inventory_loans').select('id, created_at, item_id, borrower_name, borrower_contact, qty, date_from, date_to, purpose, status, returned_at').eq('borrower_user_id', userId).order('created_at', { ascending: false }).limit(500)),
    byMail(() => sb.from('member_applications').select('*').eq('email', mail)),
    rows(sb.from('membership_applications_v2').select('*').eq('user_id', userId)),
    rows(sb.from('user_badges').select('*').eq('user_id', userId)),
    rows(sb.from('poll_votes').select('*').eq('user_id', userId).limit(500)),
    listConsents(userId).catch(() => []),
    rows(sb.from('consent_log').select('consent_type, granted, version, source, created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(500)),
    byMail(() => sb.from('newsletter_subscriptions').select('*').eq('email', mail)),
  ]);

  return {
    exportedAt: new Date().toISOString(),
    user: { id: userId, email: email || null },
    profile: profileOut,
    eventRegistrations: rsvp,
    eventOrders,
    merchOrders,
    loans,
    membershipApplications: [...applications, ...applicationsV2],
    badges,
    pollVotes,
    consents,
    consentLog,
    newsletter,
  };
}

export type PersonalData = Awaited<ReturnType<typeof collectPersonalData>>;

const s = (v: unknown, fb = '-') => {
  const t = String(v ?? '').replace(/\u0000/g, '').replace(/\s+/g, ' ').trim();
  return t || fb;
};
const d = (v: unknown) => (v ? new Date(String(v)).toLocaleDateString('cs-CZ', { timeZone: 'Europe/Prague' }) : '-');

/** Přehledné PDF ve firemním layoutu. */
export async function renderPersonalDataPdf(data: PersonalData) {
  const p = (data.profile || {}) as Record<string, unknown>;
  const fullName = `${s(p.first_name, '')} ${s(p.last_name, '')}`.trim() || '-';
  const issuedAt = new Date();
  const code = documentCode('GD', `${data.user.id}|${issuedAt.toISOString().slice(0, 10)}`);
  const b = await BrandDocument.create({ title: 'GDPR výpis dat', subject: 'Výpis osobních údajů' });
  b.title({ eyebrow: 'GDPR', title: 'Výpis osobních údajů', subtitle: 'Souhrn údajů, které o vás spolek eviduje (čl. 15 a 20 GDPR).' });
  b.metaBox([
    { label: 'Kód výpisu', value: code },
    { label: 'Datum vystavení', value: issuedAt.toLocaleDateString('cs-CZ', { timeZone: 'Europe/Prague' }) },
    { label: 'Subjekt údajů', value: fullName },
  ]);
  b.section('Profil');
  b.keyValues([
    { label: 'ID uživatele', value: data.user.id },
    { label: 'E-mail', value: s(data.user.email) },
    { label: 'Jméno', value: fullName },
    { label: 'Adresa', value: s(p.address) },
    { label: 'Školní e-mail', value: s(p.czu_email) },
    { label: 'Členské číslo', value: s(p.member_no) },
    { label: 'Člen od', value: d(p.member_since) },
    { label: 'Členství do', value: d(p.member_expires_at) },
  ]);
  b.section('Přihlášky na akce', `${data.eventRegistrations.length} záznamů`);
  b.table(
    [{ header: 'Datum', width: 90 }, { header: 'Jméno', width: 170 }, { header: 'Stav', width: 110 }, { header: 'Cena', width: 129, align: 'right' }],
    data.eventRegistrations.slice(0, 200).map((r) => [d(r.created_at), s(r.name), s(r.status), r.price_total != null ? `${s(r.price_total)} ${s(r.currency, 'CZK')}` : '-']),
    { emptyTitle: 'Žádné přihlášky' },
  );
  b.section('Objednávky', `${data.eventOrders.length + data.merchOrders.length} záznamů`);
  b.table(
    [{ header: 'Datum', width: 90 }, { header: 'Typ', width: 90 }, { header: 'Stav', width: 150 }, { header: 'Částka', width: 169, align: 'right' }],
    [
      ...data.eventOrders.map((r) => [d(r.created_at), 'Vstupenky', s(r.status), `${s(r.total_amount)} ${s(r.currency, 'CZK')}`]),
      ...data.merchOrders.map((r) => [d(r.created_at), 'Merch', s(r.status), `${s(r.total_czk)} CZK`]),
    ].slice(0, 200),
    { emptyTitle: 'Žádné objednávky' },
  );
  b.section('Výpůjčky', `${data.loans.length} záznamů`);
  b.table(
    [{ header: 'Od', width: 90 }, { header: 'Do', width: 90 }, { header: 'Účel', width: 200 }, { header: 'Stav', width: 119 }],
    data.loans.slice(0, 200).map((r) => [d(r.date_from), d(r.date_to), s(r.purpose), s(r.status)]),
    { emptyTitle: 'Žádné výpůjčky' },
  );
  b.section('Souhlasy', `${data.consents.length} záznamů`);
  b.table(
    [{ header: 'Datum', width: 110 }, { header: 'Souhlas', width: 170 }, { header: 'Verze zásad', width: 110 }, { header: 'Stav', width: 109 }],
    data.consents.slice(0, 200).map((r) => [d(r.created_at), s(r.consent_type), s(r.policy_version), r.granted ? 'Udělen' : 'Odvolán']),
    { emptyTitle: 'Žádné záznamy souhlasů' },
  );
  b.paragraph('Úplný strojově čitelný export (JSON) lze stáhnout v členské sekci (Profil → Soukromí). Žádosti o opravu údajů zasílejte na info@pupen.org.', { size: 9, color: BRAND.muted });
  b.gap(6);
  b.signatureBlock({ code, issuedAt, rightLabel: 'Správce údajů', signer: 'Studentský spolek Pupen, z.s.' });
  return b.save({ code, issuedAt, statement: 'Výpis vydal správce osobních údajů Studentský spolek Pupen, z.s.; dokument je určen pouze subjektu údajů.' });
}
