import nodemailer from 'nodemailer';
import type Mail from 'nodemailer/lib/mailer';
import { getServerSupabase } from '@/lib/supabase-server';
import { getPublicBaseUrl, getPublicHost } from '@/lib/public-base-url';
import { ensurePlainText } from '@/lib/email/plain-text';
import {
  DEFAULT_SENDER_EMAIL,
  DEFAULT_SENDER_NAMES,
  LEGACY_SENDER_NAMES,
  categoryForEmailKind,
  formatFromHeader,
  normalizeSenderNames,
  parseFromHeader,
  type EmailSenderCategory,
  type SenderNames,
} from '@/lib/email/sender-names';

export { categoryForEmailKind, type EmailSenderCategory } from '@/lib/email/sender-names';

export type MailerConfig = {
  host: string;
  user: string;
  pass: string;
  port?: number;
  secure?: boolean;
  tlsRejectUnauthorized?: boolean;
  tlsCaPem?: string;
};

export function getMailerDebugInfo(config?: MailerConfig) {
  const host = config?.host || process.env.SMTP_HOST || '';
  const user = config?.user || process.env.SMTP_USER || '';
  const port = Number(config?.port ?? process.env.SMTP_PORT) || 587;
  const secure =
    typeof config?.secure === 'boolean'
      ? config.secure
      : process.env.SMTP_SECURE
        ? process.env.SMTP_SECURE === 'true'
        : port === 465;
  const tlsRejectUnauthorized =
    typeof config?.tlsRejectUnauthorized === 'boolean'
      ? config.tlsRejectUnauthorized
      : process.env.SMTP_TLS_REJECT_UNAUTHORIZED
        ? process.env.SMTP_TLS_REJECT_UNAUTHORIZED !== 'false'
        : true;

  return {
    host,
    port,
    secure,
    tlsRejectUnauthorized,
    userHint: user ? `${user.split('@')[0]}@…` : '',
    portHint:
      port === 586
        ? 'Port 586 je neobvyklý (často se používá 587 pro STARTTLS).'
        : port === 993
          ? 'Port 993 je IMAP (ne SMTP). Pro SMTP použij typicky 465 nebo 587.'
        : port === 465
          ? 'Port 465 obvykle vyžaduje secure=true (implicitní TLS).'
          : port === 587
            ? 'Port 587 obvykle používá STARTTLS (secure=false).'
            : '',
  };
}

/**
 * Jméno pro EHLO/HELO při spojení na SMTP (mail.pupen.org).
 * Výchozí nodemailer bere `os.hostname()`; na VPS je to „vmi3072721“ (není FQDN) → posílal `[127.0.0.1]`,
 * což je vidět v hlavičkách/logu Postfixu (`helo=<[127.0.0.1]>`) a zhoršuje skóre u přísnějších filtrů.
 * Přednost má `SMTP_EHLO_NAME`, jinak veřejný host aplikace (sandbox.pupen.org / pupen.org).
 */
export function getSmtpEhloName() {
  const explicit = String(process.env.SMTP_EHLO_NAME || '').trim();
  if (explicit && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(explicit)) return explicit;
  const host = getPublicHost();
  return host && host.includes('.') && !/^(localhost|127\.)/.test(host) ? host : 'pupen.org';
}

type CompileMail = { data: Mail.Options };

/**
 * Interní hlavička s `meta.kind` e-mailu (nastavuje ji `sendMailWithQueueFallback` a zpracování fronty).
 * Slouží jen pro rozhodnutí v compile pluginu, před odesláním se odstraní.
 */
export const MAIL_KIND_HEADER = 'X-Pupen-Mail-Kind';

/** Druhy e-mailů, které jsou čistě bezpečnostní transakce (hesla, kódy, přístupy) → bez List-Unsubscribe. */
const SECURITY_KIND_RE = /password|passwd|reset|verif|otp|totp|2fa|mfa|passkey|magic|login|credential|access|security|auth|gdpr|trust_?box/;
/** Kategorie odesílatele, u kterých se odhlašovací hlavičky nepřidávají. */
const NO_UNSUBSCRIBE_CATEGORIES = new Set<EmailSenderCategory>(['security', 'trustbox']);

function addressOf(v: unknown): string | null {
  if (!v) return null;
  if (typeof v === 'string') {
    const parts = v.split(',').map((x) => x.trim()).filter(Boolean);
    if (parts.length !== 1) return null;
    const m = parts[0].match(/<([^>]+)>/);
    return (m ? m[1] : parts[0]).trim() || null;
  }
  if (Array.isArray(v)) return v.length === 1 ? addressOf(v[0]) : null;
  if (typeof v === 'object' && 'address' in (v as Record<string, unknown>)) {
    return String((v as { address?: unknown }).address || '').trim() || null;
  }
  return null;
}

function senderCategoryOf(from: unknown): EmailSenderCategory | null {
  const raw =
    typeof from === 'string'
      ? from
      : from && typeof from === 'object' && 'name' in (from as Record<string, unknown>)
        ? `"${String((from as { name?: unknown }).name || '')}" <x@x>`
        : '';
  const name = parseFromHeader(raw).name;
  if (!name) return null;
  const names = cachedSettings?.senderNames || DEFAULT_SENDER_NAMES;
  return (
    (Object.keys(names) as EmailSenderCategory[]).find((k) => names[k] === name) ||
    (Object.keys(DEFAULT_SENDER_NAMES) as EmailSenderCategory[]).find((k) => DEFAULT_SENDER_NAMES[k] === name) ||
    null
  );
}

/** Odhlašovací URL (stejná stránka jako odkaz v patičce šablon); GET = potvrzovací stránka, POST = one-click. */
export function buildListUnsubscribeUrl(email: string, extra?: { campaignId?: string | null; variant?: string | null }) {
  const qs = new URLSearchParams({ email: email.trim().toLowerCase() });
  if (extra?.campaignId) qs.set('n', extra.campaignId);
  if (extra?.variant) qs.set('v', extra.variant);
  return `${getPublicBaseUrl()}/unsubscribe?${qs.toString()}`;
}

/**
 * Doplní `List-Unsubscribe` + `List-Unsubscribe-Post` (RFC 2369 / RFC 8058) do hromadných, informačních,
 * komunitních a připomínkových e-mailů. Vynechá bezpečnostní transakce (hesla, ověřovací kódy, přístupy),
 * schránku důvěry a zprávy pro víc příjemců. Existující hlavičky volajícího nepřepisuje.
 */
function applyListUnsubscribe(d: Mail.Options, headers: Record<string, string>, keys: Set<string>, kind: string) {
  if (keys.has('list-unsubscribe') || d.list) return;
  if (kind && SECURITY_KIND_RE.test(kind)) return;
  const category = senderCategoryOf(d.from);
  if (category && NO_UNSUBSCRIBE_CATEGORIES.has(category)) return;
  const xCategory = String(headers['X-Pupen-Category'] || '').toLowerCase();
  if (xCategory && SECURITY_KIND_RE.test(xCategory)) return;
  const to = addressOf(d.to);
  if (!to || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(to)) return;
  headers['List-Unsubscribe'] = `<${buildListUnsubscribeUrl(to)}>`;
  headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
}

/**
 * Nodemailer „compile“ plugin – pojistka doručitelnosti pro VŠECHNY cesty odesílání
 * (přímé odeslání, fronta, cron, záloha logů):
 * - doplní `text/plain` z HTML, pokud chybí → multipart/alternative místo HTML-only,
 * - systémovým (ne-newsletter) zprávám přidá `Auto-Submitted: auto-generated` (RFC 3834)
 *   a potlačí automatické odpovědi Exchange (`X-Auto-Response-Suppress`),
 * - vynutí UTF-8 pro textové části,
 * - doplní `List-Unsubscribe` / `List-Unsubscribe-Post` mimo bezpečnostní transakce (viz `applyListUnsubscribe`).
 */
function deliverabilityPlugin(mail: CompileMail, callback: (err?: Error | null) => void) {
  try {
    const d = mail.data;
    const html = typeof d.html === 'string' ? d.html : '';
    if (html && (typeof d.text !== 'string' || !String(d.text).trim())) {
      d.text = ensurePlainText(null, html);
    }
    if (!d.textEncoding) d.textEncoding = 'quoted-printable';
    // Hlavičky jako pole ({ key, value }[]) necháváme beze změny.
    if (!Array.isArray(d.headers)) {
      const headers = { ...((d.headers && typeof d.headers === 'object' ? d.headers : {}) as Record<string, string>) };
      let kind = '';
      for (const k of Object.keys(headers)) {
        if (k.toLowerCase() === MAIL_KIND_HEADER.toLowerCase()) {
          kind = String(headers[k] || '').trim().toLowerCase();
          delete headers[k];
        }
      }
      const keys = new Set(Object.keys(headers).map((k) => k.toLowerCase()));
      const isBulk = keys.has('list-unsubscribe') || keys.has('precedence') || !!d.list;
      if (!isBulk) {
        if (!keys.has('auto-submitted')) headers['Auto-Submitted'] = 'auto-generated';
        if (!keys.has('x-auto-response-suppress')) headers['X-Auto-Response-Suppress'] = 'OOF, AutoReply';
      }
      applyListUnsubscribe(d, headers, keys, kind);
      d.headers = headers;
    }
    callback();
  } catch (error: unknown) {
    callback(error instanceof Error ? error : new Error(String(error)));
  }
}

export function getMailer(config?: MailerConfig) {
  const host = config?.host || process.env.SMTP_HOST;
  const user = config?.user || process.env.SMTP_USER;
  const pass = config?.pass || process.env.SMTP_PASS;
  const port = Number(config?.port ?? process.env.SMTP_PORT) || 587;
  const secure =
    typeof config?.secure === 'boolean'
      ? config.secure
      : process.env.SMTP_SECURE
        ? process.env.SMTP_SECURE === 'true'
        : port === 465;
  const tlsRejectUnauthorized =
    typeof config?.tlsRejectUnauthorized === 'boolean'
      ? config.tlsRejectUnauthorized
      : process.env.SMTP_TLS_REJECT_UNAUTHORIZED
        ? process.env.SMTP_TLS_REJECT_UNAUTHORIZED !== 'false'
        : true;

  const tlsCaPem =
    typeof config?.tlsCaPem === 'string' && config.tlsCaPem.trim()
      ? config.tlsCaPem.trim()
      : process.env.SMTP_TLS_CA_PEM
        ? String(process.env.SMTP_TLS_CA_PEM).trim()
        : '';

  if (!host || !user || !pass) {
    throw new Error('Email not configured');
  }

  if ([993, 995, 143].includes(port)) {
    throw new Error(`Invalid SMTP port ${port}. This is typically an IMAP port. Use 465 or 587.`);
  }

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    name: getSmtpEhloName(),
    auth: { user, pass },
    tls: { rejectUnauthorized: tlsRejectUnauthorized, servername: host, ...(tlsCaPem ? { ca: tlsCaPem } : {}) },
    connectionTimeout: 12_000,
    greetingTimeout: 12_000,
    socketTimeout: 18_000,
  });
  transporter.use('compile', deliverabilityPlugin);
  return transporter;
}

let cachedSettings:
  | {
      fetchedAt: number;
      smtp: MailerConfig | null;
      senderName: string | null;
      senderEmail: string | null;
      applicationNotificationEmails: string[] | null;
      applicationNotificationEmailsNew: string[] | null;
      applicationNotificationEmailsStatus: string[] | null;
      dkimSelector: string | null;
      senderNames: SenderNames;
    }
  | null = null;

interface EmailSettingsRow {
  smtp_host?: string | null;
  smtp_user?: string | null;
  smtp_pass?: string | null;
  smtp_port?: number | string | null;
  smtp_secure?: boolean | string | null;
  smtp_tls_reject_unauthorized?: boolean | string | null;
  smtp_tls_ca_pem?: string | null;
  sender_name?: string | null;
  sender_email?: string | null;
  application_notification_emails?: unknown;
  application_notification_emails_new?: unknown;
  application_notification_emails_status?: unknown;
  dkim_selector?: string | null;
  sender_names?: unknown;
}

function normalizeStringArray(input: unknown) {
  return Array.isArray(input) ? input.map((value) => String(value || '')).filter(Boolean) : null;
}

async function getEmailSettingsCached() {
  const now = Date.now();
  if (cachedSettings && now - cachedSettings.fetchedAt < 60_000) return cachedSettings;

  const supabase = getServerSupabase();
  const { data } = await supabase.from('email_settings').select('*').limit(1).maybeSingle<EmailSettingsRow>();

  const smtp_host = data?.smtp_host ? String(data.smtp_host) : '';
  const smtp_user = data?.smtp_user ? String(data.smtp_user) : '';
  const smtp_pass = data?.smtp_pass ? String(data.smtp_pass) : '';
  const smtp_port = typeof data?.smtp_port === 'number' ? data.smtp_port : Number(data?.smtp_port) || 587;
  const smtp_secure =
    typeof data?.smtp_secure === 'boolean'
      ? data.smtp_secure
      : data?.smtp_secure == null
        ? undefined
        : String(data?.smtp_secure || '') === 'true';

  const smtp_tls_reject_unauthorized =
    typeof data?.smtp_tls_reject_unauthorized === 'boolean'
      ? data.smtp_tls_reject_unauthorized
      : data?.smtp_tls_reject_unauthorized == null
        ? undefined
        : String(data.smtp_tls_reject_unauthorized || '') === 'true';
  const smtp_tls_ca_pem = data?.smtp_tls_ca_pem ? String(data.smtp_tls_ca_pem) : '';

  const smtp =
    smtp_host && smtp_user && smtp_pass
      ? {
          host: smtp_host,
          user: smtp_user,
          pass: smtp_pass,
          port: smtp_port,
          secure: smtp_secure,
          tlsRejectUnauthorized: smtp_tls_reject_unauthorized,
          tlsCaPem: smtp_tls_ca_pem,
        }
      : null;

  cachedSettings = {
    fetchedAt: now,
    smtp,
    senderName: data?.sender_name ? String(data.sender_name) : null,
    senderEmail: data?.sender_email ? String(data.sender_email) : null,
    applicationNotificationEmails: normalizeStringArray(data?.application_notification_emails),
    applicationNotificationEmailsNew: normalizeStringArray(data?.application_notification_emails_new),
    applicationNotificationEmailsStatus: normalizeStringArray(data?.application_notification_emails_status),
    dkimSelector: data?.dkim_selector ? String(data.dkim_selector) : null,
    senderNames: normalizeSenderNames(data?.sender_names, data?.sender_name),
  };
  return cachedSettings;
}

export async function getMailerWithSettings() {
  const settings = await getEmailSettingsCached().catch(() => null);
  if (settings?.smtp) return getMailer(settings.smtp);
  return getMailer();
}

export function createQueueOnlyTransporter(error?: unknown) {
  const e = error instanceof Error ? error : new Error('Email not configured');
  return {
    sendMail: async () => {
      throw e;
    },
  };
}

export async function getMailerWithSettingsOrQueueTransporter() {
  try {
    return await getMailerWithSettings();
  } catch (error: unknown) {
    return createQueueOnlyTransporter(error);
  }
}

export async function getMailerDebugInfoWithSettings() {
  const settings = await getEmailSettingsCached().catch(() => null);
  if (settings?.smtp) return getMailerDebugInfo(settings.smtp);
  return getMailerDebugInfo();
}

/**
 * Jednotná adresa odesílatele + dynamické zobrazované jméno podle typu e-mailu
 * (`"Systém Pupen 🌱 - Auth" <no-reply@pupen.org>` – stejná konvence jako pupen-auth-app).
 * Kvůli SPF/DKIM/DMARC se mění jen jméno, adresa zůstává vždy `sender_email` (výchozí no-reply@pupen.org).
 */
export async function getSenderFromSettings(category: EmailSenderCategory = 'default') {
  const settings = await getEmailSettingsCached().catch(() => null);
  const names = settings?.senderNames || DEFAULT_SENDER_NAMES;
  const email = settings?.senderEmail || DEFAULT_SENDER_EMAIL;
  return formatFromHeader(names[category] || names.default || DEFAULT_SENDER_NAMES.default, email);
}

/**
 * Pojistka pro frontu i přímé odeslání: podle `meta.kind` / `meta.template_key` doplní správné
 * zobrazované jméno a sjednotí adresu na `sender_email`, pokud `from` míří na naši doménu
 * (např. starší `"Pupen.org" <info@pupen.org>` nebo `noreply@pupen.org` z env).
 * Explicitně zvolenou (ne-výchozí) kategorii volajícího nepřepisuje na výchozí.
 */
export async function resolveCategorizedFrom(from: string | null | undefined, meta?: { kind?: unknown; template_key?: unknown } | null) {
  const settings = await getEmailSettingsCached().catch(() => null);
  const names = settings?.senderNames || DEFAULT_SENDER_NAMES;
  const senderEmail = settings?.senderEmail || DEFAULT_SENDER_EMAIL;
  const parsed = parseFromHeader(from);
  const senderDomain = senderEmail.split('@').pop()!.toLowerCase();
  const ownDomain = !parsed.email || parsed.email.toLowerCase().split('@').pop() === senderDomain;
  if (!ownDomain) return String(from);

  const fromKind = categoryForEmailKind(meta?.kind) || categoryForEmailKind(meta?.template_key);
  const knownNames = new Set(Object.values(names).concat(Object.values(DEFAULT_SENDER_NAMES)));
  const currentCategory = (Object.keys(names) as EmailSenderCategory[]).find((k) => names[k] === parsed.name);
  let name: string;
  if (fromKind && fromKind !== 'default') name = names[fromKind];
  else if (currentCategory) name = names[currentCategory];
  else if (parsed.name && !LEGACY_SENDER_NAMES.has(parsed.name) && !knownNames.has(parsed.name)) name = parsed.name;
  else name = names.default;
  return formatFromHeader(name, senderEmail);
}

export async function getApplicationNotificationEmailsFromSettings() {
  const settings = await getEmailSettingsCached().catch(() => null);
  return settings?.applicationNotificationEmails || [];
}

export async function getApplicationNewNotificationEmailsFromSettings() {
  const settings = await getEmailSettingsCached().catch(() => null);
  return settings?.applicationNotificationEmailsNew || [];
}

export async function getApplicationStatusNotificationEmailsFromSettings() {
  const settings = await getEmailSettingsCached().catch(() => null);
  return settings?.applicationNotificationEmailsStatus || [];
}

export async function getDkimSelectorFromSettings() {
  const settings = await getEmailSettingsCached().catch(() => null);
  return settings?.dkimSelector || '';
}
