import QRCode from 'qrcode';
import { requireUser, type AuthContext } from '@/lib/auth';
import { mailTemplate } from '@/lib/admin-tools-server';
import { formatDate, pick, type Lang } from '@/lib/content';
import { getDictionary } from '@/lib/get-dictionary';
import { fmt } from '@/lib/format';
import { mailMode, sendMail } from '@/lib/mailer';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import {
  ADMIN_REGISTRATION_COLUMNS,
  TICKET_TOKEN_RE,
  describeAnswers,
  formatCzk,
  normalizeCustomFields,
  normalizeRules,
  ticketPath,
  type RegistrationRules,
  type AdminRegistration,
  type CustomAnswers,
  type CustomField,
  type PaymentStatus,
  type RegistrationStatus,
} from '@/lib/registrations';
import { formatIban } from '@/lib/spayd';
import { getServerSupabase } from '@/lib/supabase-server';

/**
 * Serverová část Modulu 3 (service role). Volat jen po guardu (admin API) nebo s tajným tokenem vstupenky,
 * který funguje jako přístupový klíč k jediné registraci (vědomá výjimka z pravidla 7 jako u /api/contact):
 * ven jdou jen bezpečná data dané vstupenky.
 */

/** Akce, jak ji potřebuje vstupenka a e-maily (včetně neveřejného IBAN pro QR platbu). */
export type TicketEvent = {
  id: string;
  slug: string;
  title_cs: string;
  title_en: string;
  starts_at: string;
  ends_at: string | null;
  location_name: string;
  location_address: string;
  status: string;
  visibility: string;
  payment_iban: string | null;
  custom_fields: CustomField[];
  deleted_at: string | null;
  online_url: string | null;
  registration_rules: RegistrationRules;
  feedback_enabled: boolean;
};

const TICKET_EVENT_COLUMNS = 'id, slug, title_cs, title_en, starts_at, ends_at, location_name, location_address, status, visibility, payment_iban, custom_fields, deleted_at, online_url, registration_rules, feedback_enabled';

/** Vstupenka podle tajného tokenu: jen bezpečná pole (bez e-mailu, telefonu a interních údajů). */
export type Ticket = {
  id: string;
  full_name: string;
  status: RegistrationStatus;
  payment_status: PaymentStatus;
  amount_czk: number;
  variable_symbol: string | null;
  ticket_token: string;
  lang: Lang;
  checked_in_at: string | null;
  promoted_at: string | null;
  created_at: string;
  seats: number;
  guest_names: string | null;
  team_name: string | null;
  confirm_by: string | null;
  confirmed_at: string | null;
  refund_due_czk: number | null;
  event: TicketEvent;
};

function toTicketEvent(raw: Record<string, unknown>): TicketEvent {
  return { ...(raw as unknown as TicketEvent), custom_fields: normalizeCustomFields(raw.custom_fields), registration_rules: normalizeRules(raw.registration_rules) };
}

export async function getTicketByToken(token: string): Promise<Ticket | null> {
  if (!TICKET_TOKEN_RE.test(token)) return null;
  const { data, error } = await getServerSupabase()
    .from('event_registrations')
    .select(`id, full_name, status, payment_status, amount_czk, variable_symbol, ticket_token, lang, checked_in_at, promoted_at, created_at, seats, guest_names, team_name, confirm_by, confirmed_at, refund_due_czk, anonymized_at, event:events!inner(${TICKET_EVENT_COLUMNS})`)
    .eq('ticket_token', token)
    .is('anonymized_at', null)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const row = data as unknown as Omit<Ticket, 'event'> & { event: Record<string, unknown> | Record<string, unknown>[] };
  const event = Array.isArray(row.event) ? row.event[0] : row.event;
  if (!event || event.deleted_at) return null;
  return { ...row, amount_czk: Number(row.amount_czk) || 0, event: toTicketEvent(event) };
}

export async function loadTicketEvent(eventId: string): Promise<TicketEvent | null> {
  const { data, error } = await getServerSupabase().from('events').select(TICKET_EVENT_COLUMNS).eq('id', eventId).maybeSingle();
  if (error) throw error;
  return data ? toTicketEvent(data as Record<string, unknown>) : null;
}

/**
 * Volitelně přihlášený uživatel (Bearer token). Neplatný token = anonymní návštěvník, registrace funguje
 * i bez účtu (EVT-038). Infrastrukturní chyby se propagují.
 */
export async function optionalUser(req: Request): Promise<AuthContext | null> {
  if (!/^Bearer\s+\S+/i.test(req.headers.get('authorization') || '')) return null;
  try {
    return await requireUser(req);
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message === 'Unauthorized' || message === 'Forbidden') return null;
    throw error;
  }
}

// ---------------------------------------------------------------------------
// E-maily (Mailcow přes SMTP, bez SMTP přímé doručení na MX příjemce)
// ---------------------------------------------------------------------------
export type TicketMailKind = 'registered' | 'promoted' | 'paid' | 'cancelled' | 'reminder' | 'expired';

type MailRegistration = Pick<AdminRegistration, 'full_name' | 'email' | 'status' | 'payment_status' | 'amount_czk' | 'variable_symbol' | 'lang' | 'custom_answers'> & {
  ticket_token: string;
};

export function ticketUrl(lang: Lang, token: string) {
  return `${getPublicBaseUrl()}${ticketPath(lang, token)}`;
}

function canSend() {
  return mailMode() !== 'none';
}

/** PDF potvrzení o platbě k e-mailu „zaplaceno“ (AUT-011); jen se zapnutou automatizací. */
async function paymentReceipt(reg: MailRegistration, title: string, lang: Lang) {
  const { automationActive } = await import('@/lib/automation-config');
  if (!(await automationActive('receipt'))) return undefined;
  const t = (await getDictionary(lang)).automationMail;
  const { renderPdf } = await import('@/lib/office-pdf');
  const body = fmt(t.receiptBody, { name: reg.full_name, event: title, amount: formatCzk(Number(reg.amount_czk) || 0, lang), vs: reg.variable_symbol ?? '—', date: formatDate(new Date().toISOString(), lang, { dateStyle: 'long' }) });
  return [{ filename: 'potvrzeni-o-platbe.pdf', content: await renderPdf({ title: t.receiptTitle, body }), contentType: 'application/pdf' }];
}

/** Potvrzení registrace / posun z waitlistu / aktivace vstupenky / zrušení. Chyba se jen zaloguje. */
export async function sendTicketMail(kind: TicketMailKind, reg: MailRegistration, event: TicketEvent): Promise<boolean> {
  if (!canSend() || reg.email === 'anonymized@local') return false;
  const lang: Lang = reg.lang === 'en' ? 'en' : 'cs';
  const dict = await getDictionary(lang);
  const t = dict.ticketEmails;
  const title = pick(event as unknown as Record<string, unknown>, 'title', lang);
  const when = formatDate(event.starts_at, lang, { dateStyle: 'full', timeStyle: 'short' });
  const place = [event.location_name, event.location_address].filter(Boolean).join(', ');
  const link = ticketUrl(lang, reg.ticket_token);
  const amount = Number(reg.amount_czk) || 0;

  const statusLine = {
    confirmed: t.statusConfirmed,
    pending_payment: t.statusPendingPayment,
    waitlist: t.statusWaitlist,
    cancelled: t.statusCancelled,
  }[reg.status];

  // Úvod a předmět jde upravit v Nástrojích správy.
  const custom = await mailTemplate(`ticket.${kind}`, lang);
  const lines: string[] = [fmt(t.greeting, { name: reg.full_name }), '', custom.body ?? t.intro[kind], '', `${t.event}: ${title}`, `${t.when}: ${when}`];
  if (place) lines.push(`${t.where}: ${place}`);
  lines.push(`${t.status}: ${statusLine}`);

  if (reg.status === 'pending_payment' && amount > 0 && event.payment_iban) {
    lines.push('', t.paymentTitle, `${t.amount}: ${formatCzk(amount, lang)}`, `${t.account}: ${formatIban(event.payment_iban)}`);
    if (reg.variable_symbol) lines.push(`${t.variableSymbol}: ${reg.variable_symbol}`);
    lines.push(t.paymentHint);
  }

  const answers = describeAnswers(event.custom_fields, (reg.custom_answers ?? {}) as CustomAnswers, lang, t.yes, t.no);
  if (answers.length) {
    lines.push('', t.answersTitle);
    for (const a of answers) lines.push(`- ${a.label}: ${a.value}`);
  }

  if (kind !== 'cancelled' && kind !== 'expired') lines.push('', t.ticketLink, link, '', t.cancelHint);
  lines.push('', t.privacy, '', t.signature);

  try {
    const receipt = kind === 'paid' ? await paymentReceipt(reg, title, lang).catch(() => undefined) : undefined;
    // QR vstupenky jako příloha (potvrzená vstupenka): jde ukázat z telefonu i bez otevření webu; obsahuje jen odkaz na vstupenku.
    const qr = reg.status === 'confirmed' && kind !== 'cancelled' && kind !== 'expired' ? await QRCode.toBuffer(link, { width: 480, margin: 2, errorCorrectionLevel: 'M' }).catch(() => null) : null;
    const attachments = [...(receipt ?? []), ...(qr ? [{ filename: 'vstupenka-qr.png', content: qr, contentType: 'image/png' }] : [])];
    await sendMail({ to: [reg.email], allowDirect: true, retry: true, attachments: attachments.length ? attachments : undefined, subject: fmt(custom.subject ?? t.subject[kind], { title }), text: lines.join('\n') });
    return true;
  } catch (error) {
    console.error(`[registrations] E-mail (${kind}) se nepodařilo odeslat:`, error instanceof Error ? error.message : error);
    return false;
  }
}

/**
 * Náhradníci posunutí z waitlistu (notify_promotion = true, nastavuje DB trigger). Příznak se smaže atomicky
 * před odesláním, takže e-mail nedostane nikdo dvakrát ani při souběhu. Vrací počet posunutých.
 */
export async function notifyPromotions(eventId: string): Promise<number> {
  const supabase = getServerSupabase();
  const { data, error } = await supabase
    .from('event_registrations')
    .update({ notify_promotion: false })
    .eq('event_id', eventId)
    .eq('notify_promotion', true)
    .select(`${ADMIN_REGISTRATION_COLUMNS}, ticket_token`);
  if (error) throw error;
  const rows = (data ?? []) as (AdminRegistration & { ticket_token: string })[];
  if (!rows.length) return 0;
  const event = await loadTicketEvent(eventId);
  if (event) await Promise.all(rows.map((r) => sendTicketMail('promoted', r, event)));
  return rows.length;
}

// ---------------------------------------------------------------------------
// Hromadná zpráva účastníkům (EVT-029) a oznámení o zrušení / přesunu akce (EVT-049)
// ---------------------------------------------------------------------------
export type EventNoticeKind = 'custom' | 'changed' | 'cancelled';

/**
 * Jedna zpráva jednomu účastníkovi (každý dostane vlastní e-mail, adresy se navzájem nevidí).
 * Vlastní text píše správce; server k němu přidá hlavičku akce a odkaz na vstupenku.
 */
export async function sendEventNotice(
  kind: EventNoticeKind,
  reg: Pick<MailRegistration, 'full_name' | 'email' | 'lang' | 'ticket_token' | 'status'>,
  event: TicketEvent,
  message: { subject_cs: string; subject_en: string; body_cs: string; body_en: string },
): Promise<boolean> {
  if (!canSend() || reg.email === 'anonymized@local') return false;
  const lang: Lang = reg.lang === 'en' ? 'en' : 'cs';
  const dict = await getDictionary(lang);
  const t = dict.ticketEmails;
  const title = pick(event as unknown as Record<string, unknown>, 'title', lang);
  const when = formatDate(event.starts_at, lang, { dateStyle: 'full', timeStyle: 'short' });
  const subject = (lang === 'en' ? message.subject_en || message.subject_cs : message.subject_cs) || fmt(t.noticeSubject[kind], { title });
  const body = lang === 'en' ? message.body_en || message.body_cs : message.body_cs;
  const lines = [fmt(t.greeting, { name: reg.full_name }), '', t.noticeIntro[kind], '', `${t.event}: ${title}`, `${t.when}: ${when}`];
  if (body) lines.push('', body);
  if (kind !== 'cancelled' && reg.status !== 'cancelled') lines.push('', t.ticketLink, ticketUrl(lang, reg.ticket_token));
  lines.push('', t.noticeWhy, '', t.signature);
  try {
    await sendMail({ to: [reg.email], allowDirect: true, subject, text: lines.join('\n') });
    return true;
  } catch (error) {
    console.error(`[registrations] Oznámení (${kind}) se nepodařilo odeslat:`, error instanceof Error ? error.message : error);
    return false;
  }
}

/** Má registrace už vyplněný dotazník (EVT-031)? */
export async function hasEventFeedback(registrationId: string): Promise<boolean> {
  const { data, error } = await getServerSupabase().from('event_feedback').select('id').eq('registration_id', registrationId).maybeSingle();
  if (error) throw error;
  return !!data;
}

/** Pozvánka k dotazníku zpětné vazby 24 h po akci (EVT-031); odkaz vede na vstupenku, kde je formulář. */
export async function sendFeedbackMail(reg: Pick<MailRegistration, 'full_name' | 'email' | 'lang' | 'ticket_token'>, event: TicketEvent): Promise<boolean> {
  if (!canSend() || reg.email === 'anonymized@local') return false;
  const lang: Lang = reg.lang === 'en' ? 'en' : 'cs';
  const t = (await getDictionary(lang)).feedbackEmail;
  const title = pick(event as unknown as Record<string, unknown>, 'title', lang);
  const text = [fmt(t.greeting, { name: reg.full_name }), '', fmt(t.intro, { title }), '', t.link, ticketUrl(lang, reg.ticket_token), '', t.why, '', t.signature].join('\n');
  try {
    await sendMail({ to: [reg.email], allowDirect: true, subject: fmt(t.subject, { title }), text });
    return true;
  } catch (error) {
    console.error('[registrations] Pozvánku k dotazníku se nepodařilo odeslat:', error instanceof Error ? error.message : error);
    return false;
  }
}
