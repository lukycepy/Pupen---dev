import { getServerSupabase } from '@/lib/supabase-server';
import { requireAdmin } from '@/lib/server-auth';
import {
  decryptJson,
  encryptJson,
  generateSecretCode,
  generateVerificationCode,
  normalizeSecretCode,
  pepperedHash,
  randomToken,
  safeHexEqual,
} from '@/lib/trustbox/anon-crypto';

/**
 * Anonymní schránka důvěry. Zásady:
 * - e-mail slouží jen k ověření příslušnosti k ČZU, v DB žije max. 5 minut a po podání se maže,
 * - neukládá se IP ani User-Agent, nic z toho se neloguje (ani do audit logu, ani do konzole),
 * - obsah podnětu i zpráv je šifrovaný (AES-256-GCM), tajný kód je uložen jen jako hash s pepřem.
 */

export const ANON_MODULE_ID = 'schranka_anon';
export const ANON_VERIFICATION_TTL_MS = 5 * 60_000;
export const ANON_SLA_HOURS = 48;
export const ANON_MAX_HANDLERS = 2;
export const ANON_CATEGORIES = ['harassment', 'discrimination', 'safety', 'study', 'association', 'other'] as const;
export type AnonCategory = (typeof ANON_CATEGORIES)[number];
export const ANON_STATUSES = ['new', 'in_progress', 'waiting', 'resolved', 'closed'] as const;
export type AnonStatus = (typeof ANON_STATUSES)[number];

const MAX_ATTEMPTS = 5;

export type AnonReportContent = { subject: string; body: string };
export type AnonMessageBody = { text?: string; fields?: { name?: string; contact?: string; details?: string }; prompt?: string };
export type AnonMessageView = { id: string; sender: 'reporter' | 'handler'; kind: 'text' | 'info_request' | 'info_response'; body: AnonMessageBody; created_at: string };

/** Povolené jsou adresy @czu.cz a libovolné subdomény (*.czu.cz). */
export function isCzuEmail(email: string) {
  const v = String(email || '').trim().toLowerCase();
  const m = v.match(/^[a-z0-9._%+-]{1,64}@([a-z0-9-]+\.)*czu\.cz$/);
  return !!m && v.length <= 254;
}

const clip = (v: unknown, n: number) => String(v ?? '').replace(/\u0000/g, '').trim().slice(0, n);

async function sendDirectMail(to: string, subject: string, text: string) {
  // Záměrně bez fronty: e-mail ani obsah se nesmí uložit do email_queue/email_audit_logs.
  const { getMailerWithSettings, getSenderFromSettings } = await import('@/lib/email/mailer');
  const transporter = await getMailerWithSettings();
  const from = await getSenderFromSettings('security');
  await transporter.sendMail({ from, to, subject, text, html: `<div style="font-family:sans-serif;color:#1c1917;white-space:pre-line">${text.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c] as string)}</div>` });
}

/** Krok 1: ověřovací kód na školní e-mail. Vrací token, kterým klient prokáže pokus. */
export async function startAnonVerification(email: string, lang: 'cs' | 'en') {
  const normalized = String(email || '').trim().toLowerCase();
  if (!isCzuEmail(normalized)) return { ok: false as const, code: 'EMAIL_NOT_CZU' };
  const sb = getServerSupabase();
  await purgeExpiredAnonVerifications();
  const token = randomToken();
  const code = generateVerificationCode();
  const ins = await sb
    .from('trust_box_verifications')
    .insert([{ kind: 'anonymous', email: normalized, email_type: 'czu', token_hash: pepperedHash(token, 'vtoken'), code_hash: pepperedHash(code, 'vcode'), draft: {}, expires_at: new Date(Date.now() + ANON_VERIFICATION_TTL_MS).toISOString() }])
    .select('id')
    .single();
  if (ins.error || !ins.data) return { ok: false as const, code: 'SAVE_FAILED' };
  try {
    const en = lang === 'en';
    await sendDirectMail(
      normalized,
      en ? 'Trust box – verification code' : 'Schránka důvěry – ověřovací kód',
      en
        ? `Your verification code: ${code}\n\nThe code is valid for 5 minutes. This address is deleted right after you submit the report and is never linked to it.`
        : `Váš ověřovací kód: ${code}\n\nKód platí 5 minut. Tato adresa se ihned po odeslání podnětu smaže a s podnětem se nikdy nespojí.`,
    );
  } catch {
    await sb.from('trust_box_verifications').delete().eq('id', ins.data.id);
    return { ok: false as const, code: 'EMAIL_FAILED' };
  }
  return { ok: true as const, token };
}

/** Krok 2: ověření kódu + založení podnětu. Ověřovací záznam (s e-mailem) se vždy tvrdě smaže. */
export async function submitAnonReport(input: { token: string; code: string; category: string; subject: string; body: string; lang: 'cs' | 'en' }) {
  const sb = getServerSupabase();
  const tokenHash = pepperedHash(String(input.token || ''), 'vtoken');
  const row = await sb
    .from('trust_box_verifications')
    .select('id, email, code_hash, expires_at, attempts')
    .eq('kind', 'anonymous')
    .eq('token_hash', tokenHash)
    .maybeSingle<{ id: string; email: string; code_hash: string; expires_at: string; attempts: number }>();
  if (row.error || !row.data) return { ok: false as const, code: 'VERIFICATION_NOT_FOUND' };
  const v = row.data;
  if (Date.parse(v.expires_at) < Date.now()) {
    await sb.from('trust_box_verifications').delete().eq('id', v.id);
    return { ok: false as const, code: 'VERIFICATION_EXPIRED' };
  }
  const codeOk = safeHexEqual(pepperedHash(String(input.code || '').replace(/\D/g, ''), 'vcode'), v.code_hash);
  if (!codeOk) {
    const attempts = (v.attempts || 0) + 1;
    if (attempts >= MAX_ATTEMPTS) await sb.from('trust_box_verifications').delete().eq('id', v.id);
    else await sb.from('trust_box_verifications').update({ attempts }).eq('id', v.id);
    return { ok: false as const, code: 'INVALID_CODE' };
  }

  const subject = clip(input.subject, 200);
  const body = clip(input.body, 10_000);
  const category = (ANON_CATEGORIES as readonly string[]).includes(input.category) ? input.category : 'other';
  if (subject.length < 3 || body.length < 10) return { ok: false as const, code: 'CONTENT_TOO_SHORT' };

  const email = v.email;
  // E-mail okamžitě pryč – ještě před založením podnětu, ať v DB nikdy neexistují obě informace zároveň.
  await sb.from('trust_box_verifications').delete().eq('id', v.id);

  const secret = generateSecretCode();
  const ins = await sb
    .from('trust_box_anon_reports')
    .insert([{ secret_hash: pepperedHash(normalizeSecretCode(secret), 'secret'), category, content_enc: encryptJson({ subject, body } satisfies AnonReportContent) }])
    .select('id')
    .single();
  if (ins.error || !ins.data) return { ok: false as const, code: 'SAVE_FAILED' };

  let mailed = true;
  try {
    const en = input.lang === 'en';
    await sendDirectMail(
      email,
      en ? 'Trust box – your secret report code' : 'Schránka důvěry – tajný kód podnětu',
      en
        ? `Your secret code: ${secret}\n\nUse it at pupen.org/en/anonymni-schranka to return to the anonymous chat. Keep it safe – nobody can recover it for you.`
        : `Váš tajný kód: ${secret}\n\nPomocí něj se na pupen.org/cs/anonymni-schranka vrátíte do anonymního chatu. Uschovejte si ho – nikdo ho za vás neobnoví.`,
    );
  } catch {
    mailed = false;
  }
  return { ok: true as const, secret, mailed };
}

async function findReportBySecret(secret: string) {
  const norm = normalizeSecretCode(secret);
  if (norm.length !== 16) return null;
  const sb = getServerSupabase();
  const res = await sb.from('trust_box_anon_reports').select('*').eq('secret_hash', pepperedHash(norm, 'secret')).maybeSingle();
  if (res.error || !res.data) return null;
  return res.data as AnonReportRow;
}

export type AnonReportRow = {
  id: string;
  category: string;
  content_enc: string;
  status: AnonStatus;
  created_at: string;
  updated_at: string;
  last_reporter_at: string;
  last_handler_at: string | null;
  first_response_at: string | null;
  info_requested_at: string | null;
  sla_notified_at: string | null;
  closed_at: string | null;
};

async function loadMessages(reportId: string): Promise<AnonMessageView[]> {
  const res = await getServerSupabase().from('trust_box_anon_messages').select('id, sender, kind, body_enc, created_at').eq('report_id', reportId).order('created_at', { ascending: true }).limit(500);
  if (res.error) throw res.error;
  return ((res.data || []) as Array<{ id: string; sender: AnonMessageView['sender']; kind: AnonMessageView['kind']; body_enc: string; created_at: string }>).map((m) => ({
    id: m.id,
    sender: m.sender,
    kind: m.kind,
    body: decryptJson<AnonMessageBody>(m.body_enc) || {},
    created_at: m.created_at,
  }));
}

function reportView(r: AnonReportRow) {
  const c = decryptJson<AnonReportContent>(r.content_enc) || { subject: '', body: '' };
  return { id: r.id, category: r.category, status: r.status, subject: c.subject, body: c.body, created_at: r.created_at, last_reporter_at: r.last_reporter_at, last_handler_at: r.last_handler_at, first_response_at: r.first_response_at, info_requested_at: r.info_requested_at };
}

/** Pohled nahlašujícího (přes tajný kód). Neobsahuje interní ID. */
export async function getReporterThread(secret: string) {
  const r = await findReportBySecret(secret);
  if (!r) return null;
  const view = reportView(r);
  const messages = await loadMessages(r.id);
  const pendingInfo = messages.some((m) => m.kind === 'info_request') && !messages.some((m) => m.kind === 'info_response' && Date.parse(m.created_at) > Date.parse(r.info_requested_at || '1970-01-01'));
  return { report: { ...view, id: undefined }, messages: messages.map((m) => ({ ...m, id: m.id })), pendingInfo };
}

export async function postReporterMessage(secret: string, input: { text?: string; fields?: AnonMessageBody['fields'] }) {
  const r = await findReportBySecret(secret);
  if (!r) return { ok: false as const, code: 'NOT_FOUND' };
  if (r.status === 'closed') return { ok: false as const, code: 'CLOSED' };
  const sb = getServerSupabase();
  let body: AnonMessageBody;
  let kind: AnonMessageView['kind'] = 'text';
  if (input.fields) {
    const fields = { name: clip(input.fields.name, 120), contact: clip(input.fields.contact, 200), details: clip(input.fields.details, 4000) };
    if (!fields.name && !fields.contact && !fields.details) return { ok: false as const, code: 'EMPTY' };
    body = { fields };
    kind = 'info_response';
  } else {
    const text = clip(input.text, 5000);
    if (!text) return { ok: false as const, code: 'EMPTY' };
    body = { text };
  }
  const ins = await sb.from('trust_box_anon_messages').insert([{ report_id: r.id, sender: 'reporter', kind, body_enc: encryptJson(body) }]);
  if (ins.error) throw ins.error;
  const now = new Date().toISOString();
  await sb.from('trust_box_anon_reports').update({ last_reporter_at: now, updated_at: now, ...(r.status === 'waiting' || r.status === 'resolved' ? { status: 'in_progress' } : {}) }).eq('id', r.id);
  return { ok: true as const };
}

// ---------------------------------------------------------------------------
// Pověřené osoby (trust_box_handler)

export async function isTrustBoxHandler(userId: string) {
  const res = await getServerSupabase().from('trust_box_handlers').select('user_id').eq('user_id', userId).maybeSingle();
  return !res.error && !!res.data;
}

/** Guard: přihlášený admin, který je zároveň pověřenou osobou. Superadmin bez role nemá přístup. */
export async function requireTrustBoxHandler(req: Request) {
  const { user, profile } = await requireAdmin(req);
  if (!(await isTrustBoxHandler(user.id))) throw new Error('Forbidden');
  return { user, profile };
}

export async function listHandlerReports() {
  const res = await getServerSupabase().from('trust_box_anon_reports').select('*').order('created_at', { ascending: false }).limit(300);
  if (res.error) throw res.error;
  const now = Date.now();
  return ((res.data || []) as AnonReportRow[]).map((r) => {
    const v = reportView(r);
    const pastSla = !r.first_response_at && r.status === 'new' && now - Date.parse(r.created_at) > ANON_SLA_HOURS * 3600_000;
    return { ...v, body: undefined, pastSla, unread: !r.last_handler_at || Date.parse(r.last_reporter_at) > Date.parse(r.last_handler_at) };
  });
}

export async function getHandlerThread(id: string) {
  const res = await getServerSupabase().from('trust_box_anon_reports').select('*').eq('id', id).maybeSingle();
  if (res.error) throw res.error;
  if (!res.data) return null;
  const r = res.data as AnonReportRow;
  return { report: reportView(r), messages: await loadMessages(r.id) };
}

export async function handlerPost(id: string, input: { text?: string; requestInfo?: boolean; status?: string }) {
  const sb = getServerSupabase();
  const cur = await sb.from('trust_box_anon_reports').select('id, status, first_response_at').eq('id', id).maybeSingle<{ id: string; status: AnonStatus; first_response_at: string | null }>();
  if (cur.error) throw cur.error;
  if (!cur.data) return { ok: false as const, code: 'NOT_FOUND' };
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { updated_at: now };
  const text = clip(input.text, 5000);
  if (text || input.requestInfo) {
    const body: AnonMessageBody = input.requestInfo ? { prompt: text || undefined } : { text };
    const ins = await sb.from('trust_box_anon_messages').insert([{ report_id: id, sender: 'handler', kind: input.requestInfo ? 'info_request' : 'text', body_enc: encryptJson(body) }]);
    if (ins.error) throw ins.error;
    patch.last_handler_at = now;
    if (!cur.data.first_response_at) patch.first_response_at = now;
    if (input.requestInfo) patch.info_requested_at = now;
    if (cur.data.status === 'new') patch.status = 'in_progress';
  }
  if (input.status && (ANON_STATUSES as readonly string[]).includes(input.status)) {
    patch.status = input.status;
    patch.closed_at = input.status === 'closed' ? now : null;
    if (!cur.data.first_response_at && input.status !== 'new') patch.first_response_at = now;
  }
  const up = await sb.from('trust_box_anon_reports').update(patch).eq('id', id);
  if (up.error) throw up.error;
  return { ok: true as const };
}

/** Označí čtení (handler otevřel vlákno) – bez zápisu do audit logu obsahu. */
export async function markHandlerSeen(id: string) {
  await getServerSupabase().from('trust_box_anon_reports').update({ last_handler_at: new Date().toISOString() }).eq('id', id).is('last_handler_at', null);
}

export async function deleteAnonReport(id: string) {
  const res = await getServerSupabase().from('trust_box_anon_reports').delete().eq('id', id);
  if (res.error) throw res.error;
}

// ---------------------------------------------------------------------------
// Úklid a SLA (cron)

/** Tvrdě smaže anonymní ověření starší než 5 minut (nedokončené pokusy). */
export async function purgeExpiredAnonVerifications() {
  const cutoff = new Date(Date.now() - ANON_VERIFICATION_TTL_MS).toISOString();
  const sb = getServerSupabase();
  const a = await sb.from('trust_box_verifications').delete().eq('kind', 'anonymous').lt('created_at', cutoff).select('id');
  const b = await sb.from('trust_box_verifications').delete().eq('kind', 'anonymous').lt('expires_at', new Date().toISOString()).select('id');
  return (a.data?.length || 0) + (b.data?.length || 0);
}

/** Upozorní pověřené osoby na podněty bez reakce > 48 h (jednou na podnět, bez obsahu). */
export async function runAnonSlaCheck() {
  const sb = getServerSupabase();
  const cutoff = new Date(Date.now() - ANON_SLA_HOURS * 3600_000).toISOString();
  const res = await sb.from('trust_box_anon_reports').select('id').is('first_response_at', null).is('sla_notified_at', null).in('status', ['new']).lt('created_at', cutoff).limit(200);
  if (res.error) throw res.error;
  const ids = ((res.data || []) as Array<{ id: string }>).map((r) => r.id);
  if (!ids.length) return { overdue: 0, notified: 0 };
  const h = await sb.from('trust_box_handlers').select('user_id');
  const userIds = ((h.data || []) as Array<{ user_id: string }>).map((r) => r.user_id);
  const profs = userIds.length ? await sb.from('profiles').select('email').in('id', userIds) : { data: [] };
  const emails = Array.from(new Set(((profs.data || []) as Array<{ email: string | null }>).map((p) => String(p.email || '').trim()).filter(Boolean)));
  if (!emails.length) return { overdue: ids.length, notified: 0 };
  let sent = 0;
  for (const to of emails) {
    try {
      await sendDirectMail(to, `Schránka důvěry: ${ids.length} podnětů bez reakce > ${ANON_SLA_HOURS} h`, `V anonymní schránce důvěry čeká ${ids.length} podnětů déle než ${ANON_SLA_HOURS} hodin bez reakce.\nOtevřete administraci → Anonymní schránka důvěry.`);
      sent++;
    } catch {}
  }
  if (sent) await sb.from('trust_box_anon_reports').update({ sla_notified_at: new Date().toISOString() }).in('id', ids);
  return { overdue: ids.length, notified: sent ? ids.length : 0 };
}
