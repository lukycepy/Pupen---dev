import { formatDatePrague, formatDateTimePrague } from '@/lib/time/prague';

import { getPublicBaseUrl } from '@/lib/public-base-url';
import { buildPaymentQrPath } from '@/lib/payments/spd';
import { ensurePlainText } from '@/lib/email/plain-text';

export type EmailTemplateKey =
  | 'ticket'
  | 'rsvp_payment_reminder'
  | 'event_feedback_request'
  | 'waitlist_offer'
  | 'admin_password'
  | 'password_reset'
  | 'security_notification'
  | 'trust_box_verify'
  | 'trust_box_confirm'
  | 'trust_box_admin_reply'
  | 'newsletter_doi_confirm'
  | 'member_access'
  | 'member_welcome'
  | 'membership_expiry'
  | 'application_received'
  | 'application_new_admin'
  | 'application_approved_access'
  | 'application_status'
  | 'application_status_admin'
  | 'invoice_request'
  | 'billing_invoice_sent'
  | 'invoice_paid'
  | 'refund_request'
  | 'refund_status'
  | 'contact_message'
  | 'newsletter';

export function listEmailTemplates() {
  return [
    {
      key: 'ticket' as const,
      label: 'Vstupenka / RSVP',
      variables: [
        'email',
        'name',
        'eventTitle',
        'attendees',
        'paymentMethod',
        'qrToken',
        'status',
        'bankAccount',
      ],
    },
    {
      key: 'rsvp_payment_reminder' as const,
      label: 'RSVP - pripominka platby',
      variables: [
        'email',
        'name',
        'eventTitle',
        'attendees',
        'bankAccount',
        'vs',
        'dueDate',
        'priceTotal',
        'pricingLabel',
        'pricingLabelEn',
        'memberUrl',
        'eventUrl',
        'ticketPdfUrl',
        'remainingHours',
        'stage',
        'lang',
      ],
    },
    {
      key: 'event_feedback_request' as const,
      label: 'Akce - zadost o feedback',
      variables: ['email', 'name', 'eventTitle', 'eventDate', 'feedbackUrl', 'lang'],
    },
    {
      key: 'waitlist_offer' as const,
      label: 'Waitlist nabídka',
      variables: ['email', 'name', 'eventTitle', 'attendees', 'offerUrl', 'offerExpiresAt', 'priceTotal', 'pricingLabel', 'lang'],
    },
    {
      key: 'admin_password' as const,
      label: 'Admin přístup (heslo)',
      variables: ['email', 'firstName', 'password'],
    },
    {
      key: 'password_reset' as const,
      label: 'Reset hesla',
      variables: ['email', 'resetUrl', 'lang'],
    },
    {
      key: 'security_notification' as const,
      label: 'Bezpečnostní upozornění (změna hesla, 2FA, Passkey, role)',
      variables: ['email', 'eventLabelCs', 'eventLabelEn', 'occurredAt', 'ip', 'userAgent', 'detailCs', 'detailEn', 'securityUrl', 'lang'],
    },
    {
      key: 'trust_box_verify' as const,
      label: 'Schránka důvěry – ověření e‑mailu',
      variables: ['toEmail', 'firstName', 'verifyUrl', 'code', 'lang'],
    },
    {
      key: 'trust_box_confirm' as const,
      label: 'Schránka důvěry – potvrzení',
      variables: ['toEmail', 'firstName', 'threadUrl', 'followupCode', 'lang'],
    },
    {
      key: 'trust_box_admin_reply' as const,
      label: 'Schránka důvěry – odpověď správce',
      variables: ['toEmail', 'firstName', 'threadUrl', 'adminName', 'message', 'lang'],
    },
    {
      key: 'member_access' as const,
      label: 'Člen – aktivace přístupu',
      variables: ['toEmail', 'firstName', 'actionUrl', 'lang'],
    },
    {
      key: 'member_welcome' as const,
      label: 'Člen – welcome',
      variables: ['toEmail', 'firstName', 'lang'],
    },
    {
      key: 'membership_expiry' as const,
      label: 'Členství – expirace',
      variables: ['toEmail', 'firstName', 'expiresAt', 'daysLeft', 'lang'],
    },
    {
      key: 'application_status' as const,
      label: 'Přihláška – změna stavu',
      variables: ['toEmail', 'firstName', 'status', 'reason', 'pdfUrl', 'lang'],
    },
    {
      key: 'application_status_admin' as const,
      label: 'Přihláška: změna stavu (admin)',
      variables: ['toEmail', 'firstName', 'lastName', 'status', 'reason', 'adminLink', 'lang'],
    },
    {
      key: 'application_received' as const,
      label: 'Přihláška – potvrzení uchazeči',
      variables: ['toEmail', 'firstName', 'lastName', 'lang'],
    },
    {
      key: 'application_new_admin' as const,
      label: 'Přihláška – upozornění předseda/admin',
      variables: ['toEmail', 'firstName', 'lastName', 'membershipType', 'adminLink', 'lang'],
    },
    {
      key: 'application_approved_access' as const,
      label: 'Přihláška – schválení + přístup + PDF',
      variables: ['toEmail', 'firstName', 'lastName', 'actionUrl', 'pdfUrl', 'lang'],
    },
    {
      key: 'invoice_request' as const,
      label: 'Žádost o fakturu (interní)',
      variables: ['toEmail', 'replyTo', 'rsvpId', 'eventId', 'eventTitle', 'email', 'buyerType', 'buyerName', 'buyerAddress', 'ico', 'dic', 'note'],
    },
    {
      key: 'invoice_paid' as const,
      label: 'Faktura – uhrazeno',
      variables: ['toEmail', 'buyerName', 'invoiceNumber', 'vs', 'total', 'currency', 'lang'],
    },
    {
      key: 'billing_invoice_sent' as const,
      label: 'Faktury – odeslání faktury',
      variables: ['toEmail', 'buyerName', 'invoiceNumber', 'vs', 'total', 'currency', 'dueDate', 'pdfUrl', 'lang'],
    },
    {
      key: 'refund_request' as const,
      label: 'Žádost o refund (interní)',
      variables: ['toEmail', 'replyTo', 'rsvpId', 'eventId', 'eventTitle', 'email', 'reason', 'note'],
    },
    {
      key: 'refund_status' as const,
      label: 'Refund – změna stavu (žadatel)',
      variables: ['toEmail', 'refundLogId', 'rsvpId', 'eventId', 'eventTitle', 'status', 'amount', 'currency', 'note'],
    },
    {
      key: 'contact_message' as const,
      label: 'Kontakt – nová zpráva (interní)',
      variables: ['name', 'email', 'subject', 'message', 'createdAt', 'messageId'],
    },
    {
      key: 'newsletter' as const,
      label: 'Newsletter',
      variables: ['subject', 'preheader', 'html', 'unsubLink', 'preferencesLink', 'variant'],
    },
    {
      key: 'newsletter_doi_confirm' as const,
      label: 'Newsletter – potvrzení odběru (DOI)',
      variables: ['toEmail', 'firstName', 'confirmUrl', 'lang'],
    },
  ];
}

function escapeHtml(input: any) {
  return String(input ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function csVocativeFirstName(input: any) {
  const raw = String(input || '').trim();
  if (!raw) return '';
  const parts = raw.split(/\s+/);
  const first = parts[0] || '';
  const rest = parts.slice(1).join(' ');
  const lower = first.toLowerCase();

  const irregular: Record<string, string> = {
    petr: 'Petře',
    pavel: 'Pavle',
    lukáš: 'Lukáši',
    tomáš: 'Tomáši',
    ondřej: 'Ondřeji',
    matěj: 'Matěji',
  };
  let v = irregular[lower];
  if (!v) {
    if (lower.endsWith('š') || lower.endsWith('j') || lower.endsWith('č') || lower.endsWith('ž')) v = `${first}i`;
    else if (lower.endsWith('a')) v = `${first.slice(0, -1)}o`;
    else if (lower.endsWith('ek')) v = `${first.slice(0, -2)}ku`;
    else if (lower.endsWith('el')) v = `${first.slice(0, -2)}le`;
    else if (lower.endsWith('r') || lower.endsWith('n') || lower.endsWith('m') || lower.endsWith('l')) v = `${first}e`;
    else v = `${first}e`;
  }

  return [v, rest].filter(Boolean).join(' ');
}

/* ------------------------------------------------------------------------------------------------
 * Layout e-mailů Pupen 🌱
 *
 * Zásady (kompatibilita poštovních klientů):
 * - žádné inline <svg> (Gmail/Outlook ho zahazují) → typografie, emoji 🌱 a <img> s absolutní URL,
 *   vždy s `alt`, `width` a `height` (logo: `${getPublicBaseUrl()}/logo.png`),
 * - tabulkový layout + inline styly = solidní fallback i pro klienty bez <style> (Gmail app, Outlook),
 * - <style> jen jako vylepšení: dark mode (`prefers-color-scheme`, Outlook.com `[data-ogsc]`) a mobil,
 * - text/plain verzi generuje `emailHtmlToText()` (lib/email/plain-text.ts) + nodemailer plugin v mailer.ts.
 * ---------------------------------------------------------------------------------------------- */

type ToneColors = { accent: string; soft: string; border: string; ink: string; emoji: string };

/**
 * Kategorie e-mailu → barevné téma (horní pruh karty, štítek, CTA tlačítko, zvýrazněné boxy).
 * Sémantika: zelená = spolek/členství, smaragdová = akce, teal = novinky, modrá = finance,
 * jantarová = zabezpečení, břidlicová = systém/zálohy, fialová = schránka důvěry.
 */
export type EmailCategory = 'default' | 'membership' | 'events' | 'newsletter' | 'finance' | 'security' | 'system' | 'trustbox';

export const EMAIL_CATEGORY_THEMES: Record<EmailCategory, ToneColors & { accentDark: string; label: { cs: string; en: string } }> = {
  default: { accent: '#16a34a', accentDark: '#15803d', soft: '#f0fdf4', border: '#bbf7d0', ink: '#166534', emoji: '🌱', label: { cs: 'Pupen', en: 'Pupen' } },
  membership: { accent: '#16a34a', accentDark: '#15803d', soft: '#f0fdf4', border: '#bbf7d0', ink: '#166534', emoji: '🌱', label: { cs: 'Členství', en: 'Membership' } },
  events: { accent: '#059669', accentDark: '#047857', soft: '#ecfdf5', border: '#a7f3d0', ink: '#065f46', emoji: '🎟️', label: { cs: 'Akce', en: 'Events' } },
  newsletter: { accent: '#0d9488', accentDark: '#0f766e', soft: '#f0fdfa', border: '#99f6e4', ink: '#115e59', emoji: '📰', label: { cs: 'Novinky', en: 'News' } },
  finance: { accent: '#2563eb', accentDark: '#1d4ed8', soft: '#eff6ff', border: '#bfdbfe', ink: '#1e40af', emoji: '💳', label: { cs: 'Finance', en: 'Finance' } },
  security: { accent: '#d97706', accentDark: '#b45309', soft: '#fffbeb', border: '#fde68a', ink: '#92400e', emoji: '🔐', label: { cs: 'Zabezpečení', en: 'Security' } },
  system: { accent: '#475569', accentDark: '#334155', soft: '#f8fafc', border: '#e2e8f0', ink: '#334155', emoji: '⚙️', label: { cs: 'Systém', en: 'System' } },
  trustbox: { accent: '#7c3aed', accentDark: '#6d28d9', soft: '#f5f3ff', border: '#ddd6fe', ink: '#5b21b6', emoji: '🛡️', label: { cs: 'Schránka důvěry', en: 'Trust box' } },
};

/** Komu je e-mail určen: veřejnost/členové/uchazeči vs. interní (admini, systém, zabezpečení). */
export type EmailAudience = 'public' | 'internal';

/** Šablona → kategorie a publikum. Určuje barvy i hlavičku („Studentský spolek Pupen, z.s.“ vs. „Systém Pupen 🌱“). */
export const EMAIL_TEMPLATE_META: Record<EmailTemplateKey, { category: EmailCategory; audience: EmailAudience }> = {
  ticket: { category: 'events', audience: 'public' },
  rsvp_payment_reminder: { category: 'events', audience: 'public' },
  event_feedback_request: { category: 'events', audience: 'public' },
  waitlist_offer: { category: 'events', audience: 'public' },
  admin_password: { category: 'security', audience: 'internal' },
  password_reset: { category: 'security', audience: 'internal' },
  security_notification: { category: 'security', audience: 'internal' },
  trust_box_verify: { category: 'trustbox', audience: 'public' },
  trust_box_confirm: { category: 'trustbox', audience: 'public' },
  trust_box_admin_reply: { category: 'trustbox', audience: 'public' },
  newsletter_doi_confirm: { category: 'newsletter', audience: 'public' },
  newsletter: { category: 'newsletter', audience: 'public' },
  member_access: { category: 'membership', audience: 'public' },
  member_welcome: { category: 'membership', audience: 'public' },
  membership_expiry: { category: 'membership', audience: 'public' },
  application_received: { category: 'membership', audience: 'public' },
  application_approved_access: { category: 'membership', audience: 'public' },
  application_status: { category: 'membership', audience: 'public' },
  application_new_admin: { category: 'membership', audience: 'internal' },
  application_status_admin: { category: 'membership', audience: 'internal' },
  invoice_request: { category: 'finance', audience: 'internal' },
  billing_invoice_sent: { category: 'finance', audience: 'public' },
  invoice_paid: { category: 'finance', audience: 'public' },
  refund_request: { category: 'finance', audience: 'internal' },
  refund_status: { category: 'finance', audience: 'public' },
  contact_message: { category: 'default', audience: 'internal' },
};

/** Tóny pro boxy uvnitř obsahu (stav, varování). Kategorie z EMAIL_CATEGORY_THEMES mají přednost pro layout. */
export type EmailTone = 'green' | 'amber' | 'red' | 'blue' | 'stone' | EmailCategory;

const BASE_TONES: Record<'green' | 'amber' | 'red' | 'blue' | 'stone', ToneColors> = {
  green: EMAIL_CATEGORY_THEMES.membership,
  amber: EMAIL_CATEGORY_THEMES.security,
  red: { accent: '#dc2626', soft: '#fef2f2', border: '#fecaca', ink: '#991b1b', emoji: '⚠️' },
  blue: EMAIL_CATEGORY_THEMES.finance,
  stone: EMAIL_CATEGORY_THEMES.system,
};
const TONES: Record<EmailTone, ToneColors> = { ...EMAIL_CATEGORY_THEMES, ...BASE_TONES };

/** Kontext právě vykreslované šablony (renderEmailTemplate je synchronní → bezpečné). */
let activeTemplateMeta: { category: EmailCategory; audience: EmailAudience } | null = null;

/** Barvy kategorie aktivní šablony pro zvýraznění uvnitř obsahu (odkazy, rámečky, QR bloky). */
const activeTheme = () => EMAIL_CATEGORY_THEMES[activeTemplateMeta?.category || 'default'];
const accentColor = () => activeTheme().accentDark;
const accentSoft = () => activeTheme().soft;
const accentBorder = () => activeTheme().border;
const accentInk = () => activeTheme().ink;

/** Šedý informační box (používají ho jednotlivé šablony); třída `em-box` = dark mode. */
const BOX_STYLE = 'background:#f5f5f4;border:1px solid #e7e5e4;border-radius:16px;padding:16px 18px;';

/** Styl zalamování pro buňky: dlouhé názvy souborů, e-maily a URL nesmí přetéct šířku karty (ani v Outlooku). */
const WRAP = 'word-break:break-word;overflow-wrap:anywhere;word-wrap:break-word;-ms-word-break:break-all;';
/** Styl pro všechny tabulky layoutu: pevné rozvržení = šířky sloupců nezávisí na obsahu. */
const TABLE_FIXED = 'border-collapse:collapse;table-layout:fixed;width:100%;mso-table-lspace:0pt;mso-table-rspace:0pt;';

/** Box (tabulka – Outlook ignoruje padding/pozadí u <div>); třída `em-box` = dark mode. */
function box(inner: string, opts?: { tone?: EmailTone; center?: boolean }) {
  const t = opts?.tone ? TONES[opts.tone] : null;
  const style = t
    ? `background:${t.soft};border:1px solid ${t.border};border-left:4px solid ${t.accent};border-radius:16px;padding:16px 18px;`
    : BOX_STYLE;
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="${TABLE_FIXED}"><tr><td class="${t ? 'em-box em-box-tone' : 'em-box'}" ${t ? `bgcolor="${t.soft}"` : 'bgcolor="#f5f5f4"'} style="${style}${WRAP}font-family:Arial,Helvetica,sans-serif;${opts?.center ? 'text-align:center;' : ''}">${inner}</td></tr></table>`;
}

/** Řádek „popisek: hodnota“ jako tabulka (čitelné v každém klientovi, převod do text/plain jako „Popisek: hodnota“). */
function section(label: string, value: any) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="${TABLE_FIXED}"><tr><td class="em-kv-label em-muted" valign="top" width="38%" style="padding:6px 12px 6px 0;width:38%;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.5;color:#78716c;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;${WRAP}">${escapeHtml(label)}</td><td class="em-text" valign="top" style="padding:6px 0;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1c1917;font-weight:700;${WRAP}">${escapeHtml(value)}</td></tr></table>`;
}

/** Zvýrazněná „karta“ s heslem / kódem (monospace, velké písmo, snadné kopírování). */
function secretCard(label: string, value: string, hint?: string, tone: EmailTone = 'green') {
  const t = TONES[tone];
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="${TABLE_FIXED}"><tr><td class="em-box em-box-tone" align="center" bgcolor="${t.soft}" style="background:${t.soft};border:1px dashed ${t.accent};border-radius:16px;padding:18px 16px;font-family:Arial,Helvetica,sans-serif;${WRAP}">
<div class="em-muted" style="font-size:11px;font-weight:800;letter-spacing:0.16em;text-transform:uppercase;color:${t.ink};">${escapeHtml(label)}</div>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:10px auto 0 auto;border-collapse:separate;"><tr><td class="em-secret" bgcolor="#ffffff" style="background:#ffffff;border:1px solid ${t.border};border-radius:12px;padding:12px 16px;font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:20px;line-height:1.3;font-weight:700;letter-spacing:0.12em;color:#1c1917;word-break:break-all;overflow-wrap:anywhere;">${escapeHtml(value)}</td></tr></table>
${hint ? `<div class="em-muted" style="margin-top:10px;font-size:12px;line-height:1.5;color:#78716c;font-weight:700;">${escapeHtml(hint)}</div>` : ''}
</td></tr></table>`;
}

function note(text: string, tone?: EmailTone) {
  const color = tone ? TONES[tone].ink : '#78716c';
  return `<div class="em-muted" style="margin-top:12px;font-size:13px;line-height:1.55;color:${color};font-weight:700;${WRAP}">${escapeHtml(text)}</div>`;
}

/** Svislá mezera, kterou respektuje i Outlook (prázdné <div> s výškou ignoruje). */
function spacer(px = 12) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="${TABLE_FIXED}"><tr><td height="${px}" style="height:${px}px;line-height:${px}px;font-size:${px}px;">&nbsp;</td></tr></table>`;
}

function bulletproofButton(href: string, label: string, color = '#16a34a') {
  const h = String(href || '').trim();
  const l = String(label || '').trim();
  if (!h || !l) return '';
  const width = Math.max(200, Math.min(520, l.length * 10 + 80));
  const eh = escapeHtml(h);
  const el = escapeHtml(l);
  return `<!--[if mso]>
<v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${eh}" style="height:48px;v-text-anchor:middle;width:${width}px;" arcsize="25%" stroke="f" fillcolor="${color}">
<w:anchorlock/>
<center style="color:#ffffff;font-family:Arial,sans-serif;font-size:15px;font-weight:700;">${el}</center>
</v:roundrect>
<![endif]--><!--[if !mso]><!-- -->
<a class="em-btn" href="${eh}" target="_blank" rel="noopener" style="display:inline-block;background:${color};color:#ffffff;text-decoration:none;padding:15px 26px;border-radius:12px;font-weight:700;font-size:15px;line-height:1.2;font-family:Arial,Helvetica,sans-serif;mso-hide:all;max-width:100%;${WRAP}">${el}&nbsp;&rarr;</a>
<!--<![endif]-->`;
}

const DARK_CSS = `
:root{color-scheme:light dark;supported-color-schemes:light dark;}
body,table,td,a{-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;}
table{border-collapse:collapse;table-layout:fixed;mso-table-lspace:0pt;mso-table-rspace:0pt;}
td,th,div,p,a,span{word-break:break-word;overflow-wrap:anywhere;}
img{border:0;outline:none;text-decoration:none;-ms-interpolation-mode:bicubic;max-width:100%;height:auto;}
a[x-apple-data-detectors]{color:inherit!important;text-decoration:none!important;}
@media only screen and (max-width:620px){
  .em-container{width:100%!important;max-width:100%!important;}
  .em-pad{padding-left:20px!important;padding-right:20px!important;}
  .em-title{font-size:24px!important;}
  .em-btn{display:block!important;text-align:center!important;}
  .em-kv-label{width:42%!important;}
}
@media (prefers-color-scheme:dark){
  .em-bg{background:#0c0a09!important;}
  .em-card{background:#1c1917!important;border-color:#292524!important;}
  .em-text,.em-title{color:#f5f5f4!important;}
  .em-muted{color:#a8a29e!important;}
  .em-box{background:#292524!important;border-color:#44403c!important;}
  .em-box-tone{background:#1f2a22!important;}
  .em-secret{background:#0c0a09!important;color:#f5f5f4!important;border-color:#44403c!important;}
  .em-chip{background:#292524!important;color:#d6d3d1!important;border-color:#44403c!important;}
  .em-link{color:#4ade80!important;}
}
[data-ogsc] .em-bg{background:#0c0a09!important;}
[data-ogsc] .em-card{background:#1c1917!important;border-color:#292524!important;}
[data-ogsc] .em-text,[data-ogsc] .em-title{color:#f5f5f4!important;}
[data-ogsc] .em-muted{color:#a8a29e!important;}
[data-ogsc] .em-box{background:#292524!important;border-color:#44403c!important;}
[data-ogsc] .em-secret{background:#0c0a09!important;color:#f5f5f4!important;}
[data-ogsc] .em-link{color:#4ade80!important;}
`;

/**
 * Pojistka pro obsah šablon (seznamy účastníků, QR bloky, vlastní HTML z DB override…):
 * každé tabulce doplní `table-layout:fixed` a každé buňce zalamování dlouhých slov.
 */
function hardenEmailHtml(html: string) {
  const addStyle = (tag: string, attrs: string, css: string, testRe: RegExp) => {
    if (testRe.test(attrs)) return `<${tag}${attrs}>`;
    if (/\sstyle="/i.test(attrs)) return `<${tag}${attrs.replace(/\sstyle="/i, ` style="${css}`)}>`;
    return `<${tag}${attrs} style="${css}">`;
  };
  return html
    .replace(/<table\b([^>]*)>/gi, (_m, attrs: string) => addStyle('table', attrs, 'table-layout:fixed;', /table-layout/i))
    .replace(/<td\b([^>]*)>/gi, (_m, attrs: string) => addStyle('td', attrs, WRAP, /overflow-wrap/i));
}

const CONTAINER_WIDTH = 600;
const ORG_NAME = 'Studentský spolek Pupen, z.s.';
const ORG_FACULTY = 'Fakulta agrobiologie, potravinových a přírodních zdrojů ČZU v Praze';
const SYSTEM_NAME = 'Systém Pupen 🌱';
const TECH_CONTACT = 'tech@pupen.org';

function emailDoc(opts: {
  subject: string;
  title: string;
  preheader?: string;
  badge?: string;
  /** Kategorie e-mailu (barvy). Bez uvedení se vezme z EMAIL_TEMPLATE_META vykreslované šablony. */
  category?: EmailCategory;
  /** Publikum (hlavička + kontakt v patičce). Bez uvedení z EMAIL_TEMPLATE_META, jinak 'public'. */
  audience?: EmailAudience;
  /** @deprecated barvu layoutu určuje `category`; ponecháno kvůli kompatibilitě. */
  tone?: EmailTone;
  introHtml?: string;
  contentHtml?: string;
  cta?: { href: string; label: string };
  secondaryCta?: { href: string; label: string };
  footerText?: string;
  footerHtml?: string;
  toEmail?: string;
  lang?: 'cs' | 'en';
}) {
  const subject = String(opts.subject || '').trim();
  const title = String(opts.title || '').trim();
  const preheader = String(opts.preheader || '').trim();
  const badge = String(opts.badge || '').trim();
  const introHtml = String(opts.introHtml || '').trim();
  const contentHtml = String(opts.contentHtml || '').trim();
  const footerText = String(opts.footerText || '').trim();
  const footerHtml = String(opts.footerHtml || '').trim();
  const toEmail = String(opts.toEmail || '').trim();
  const lang = opts.lang === 'en' ? 'en' : 'cs';
  const category: EmailCategory = opts.category || activeTemplateMeta?.category || 'default';
  const audience: EmailAudience = opts.audience || activeTemplateMeta?.audience || 'public';
  const tone = EMAIL_CATEGORY_THEMES[category];
  const isInternal = audience === 'internal';
  const base = getPublicBaseUrl();
  const host = (() => {
    try {
      return new URL(base).host;
    } catch {
      return 'pupen.org';
    }
  })();
  const logoUrl = `${base}/logo.png`;
  const W = CONTAINER_WIDTH;
  const font = 'font-family:Arial,Helvetica,sans-serif;';

  const ctaHref = String(opts.cta?.href || '').trim();
  const ctaLabel = String(opts.cta?.label || '').trim();
  const secondaryHref = String(opts.secondaryCta?.href || '').trim();
  const secondaryLabel = String(opts.secondaryCta?.label || '').trim();

  const row = (inner: string, style: string, extra = '') =>
    `<tr><td class="em-pad${extra ? ` ${extra}` : ''}" style="${font}${WRAP}${style}">${inner}</td></tr>`;

  const ctaBlock =
    ctaHref && ctaLabel
      ? `<tr><td class="em-pad" align="center" style="padding:24px 32px 6px 32px;${WRAP}">${bulletproofButton(ctaHref, ctaLabel, tone.accent)}</td></tr>
<tr><td class="em-pad em-muted em-fallback" align="center" style="padding:10px 32px 4px 32px;${font}font-size:12px;line-height:1.5;color:#78716c;${WRAP}">${
          lang === 'en' ? 'Button not working? Copy this link into your browser:' : 'Tlačítko nefunguje? Zkopírujte odkaz do prohlížeče:'
        }</td></tr>
<tr><td class="em-pad em-fallback" align="center" style="padding:0 32px 8px 32px;${font}font-size:12px;line-height:1.5;word-break:break-all;overflow-wrap:anywhere;"><a class="em-link" href="${escapeHtml(ctaHref)}" style="color:${tone.accent};text-decoration:underline;word-break:break-all;">${escapeHtml(ctaHref)}</a></td></tr>`
      : '';

  const secondaryBlock =
    secondaryHref && secondaryLabel
      ? `<tr><td class="em-pad" align="center" style="padding:8px 32px 4px 32px;${font}font-size:14px;line-height:1.4;${WRAP}">
<a class="em-link" href="${escapeHtml(secondaryHref)}" style="color:${tone.accent};font-weight:700;text-decoration:underline;">${escapeHtml(secondaryLabel)}</a>
</td></tr>`
      : '';

  const footerLine = footerHtml ? footerHtml : footerText ? escapeHtml(footerText) : '';
  // Sjednocená patička (CZ i EN): oficiální název spolku a fakulty.
  const orgLine = `${ORG_NAME} · ${ORG_FACULTY}`;
  const autoLine = isInternal
    ? lang === 'en'
      ? 'Automated message from the Pupen system. Technical issues: '
      : 'Automatická zpráva systému Pupen. Technické potíže: '
    : lang === 'en'
      ? 'This is an automated message from Studentský spolek Pupen.'
      : 'Toto je automatická zpráva Studentského spolku Pupen.';

  // Preheader + výplň, aby se do náhledu v klientovi nepropsal začátek těla e-mailu.
  const preheaderBlock = preheader
    ? `<div class="em-preheader" style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${escapeHtml(preheader)}${'&#847;&zwnj;&nbsp;'.repeat(30)}</div>`
    : '';

  const badgeBlock = badge
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;margin:0 0 12px 0;"><tr><td class="em-chip" bgcolor="${tone.soft}" style="background:${tone.soft};border:1px solid ${tone.border};border-radius:999px;padding:5px 12px;${font}font-size:11px;font-weight:800;letter-spacing:0.14em;text-transform:uppercase;color:${tone.ink};${WRAP}">${tone.emoji}&nbsp;${escapeHtml(badge)}</td></tr></table>`
    : '';

  // Hlavička: logo | „Pupen 🌱“ | host – vše v jedné tabulce s pevnými sloupci (nerozpadne se v Outlooku).
  const header = `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="${TABLE_FIXED}"><tr>
<td width="52" valign="middle" style="width:52px;padding:0;"><a href="${escapeHtml(base)}" style="text-decoration:none;"><img src="${escapeHtml(logoUrl)}" width="40" height="43" alt="Pupen" style="display:block;width:40px;height:43px;border:0;"/></a></td>
<td valign="middle" style="${font}${WRAP}">${
    isInternal
      ? `<div class="em-text" style="font-size:18px;line-height:1.2;font-weight:900;letter-spacing:-0.01em;color:#1c1917;">${SYSTEM_NAME}</div><div class="em-muted" style="margin-top:2px;font-size:12px;line-height:1.3;font-weight:700;color:#78716c;">${ORG_NAME}</div>`
      : `<div class="em-text" style="font-size:17px;line-height:1.25;font-weight:900;letter-spacing:-0.01em;color:#1c1917;">${ORG_NAME}</div><div class="em-muted" style="margin-top:2px;font-size:12px;line-height:1.3;font-weight:700;color:${tone.ink};">🌱 ${escapeHtml(lang === 'en' ? 'Student association at CZU Prague' : 'Studentský spolek FAPPZ ČZU')}</div>`
  }</td>
<td width="140" align="right" valign="middle" style="width:140px;${font}font-size:12px;${WRAP}"><a class="em-link" href="${escapeHtml(base)}" style="color:${tone.accentDark};text-decoration:none;font-weight:700;">${escapeHtml(host)}</a></td>
</tr></table>`;

  const html = `<!doctype html>
<html lang="${lang}" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8"/>
<meta http-equiv="Content-Type" content="text/html; charset=utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<meta name="x-apple-disable-message-reformatting"/>
<meta name="format-detection" content="telephone=no,address=no,email=no,date=no,url=no"/>
<meta name="color-scheme" content="light dark"/>
<meta name="supported-color-schemes" content="light dark"/>
<title>${escapeHtml(subject)}</title>
<!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><style>table,td,div,p,a,span{font-family:Arial,Helvetica,sans-serif!important;}</style><![endif]-->
<style>${DARK_CSS}</style>
</head>
<body class="em-bg" style="margin:0;padding:0;background:#f5f5f4;word-spacing:normal;">
${preheaderBlock}
<table class="em-bg" role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" bgcolor="#f5f5f4" style="${TABLE_FIXED}background:#f5f5f4;">
<tr><td align="center" style="padding:28px 12px;">
<!--[if mso]><table role="presentation" align="center" width="${W}" cellpadding="0" cellspacing="0" border="0" style="width:${W}px;"><tr><td><![endif]-->
<table class="em-container" role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" width="100%" style="${TABLE_FIXED}width:100%;max-width:${W}px;margin:0 auto;">
<tr><td style="padding:0 4px 16px 4px;">${header}</td></tr>
<tr><td class="em-card" bgcolor="#ffffff" style="background:#ffffff;border:1px solid #e7e5e4;border-radius:20px;overflow:hidden;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="${TABLE_FIXED}">
<tr><td bgcolor="${tone.accent}" height="6" style="background:${tone.accent};height:6px;line-height:6px;font-size:6px;border-radius:20px 20px 0 0;">&nbsp;</td></tr>
${row(`${badgeBlock}<h1 class="em-title" style="margin:0;${font}font-size:28px;line-height:1.2;font-weight:900;letter-spacing:-0.02em;color:#1c1917;${WRAP}">${escapeHtml(title)}</h1>`, 'padding:28px 32px 6px 32px;')}
${introHtml ? row(introHtml, 'padding:14px 32px 0 32px;color:#292524;font-size:16px;line-height:1.6;', 'em-text') : ''}
${contentHtml ? row(contentHtml, 'padding:16px 32px 0 32px;color:#292524;font-size:15px;line-height:1.6;', 'em-text') : ''}
${ctaBlock}
${secondaryBlock}
<tr><td height="28" style="height:28px;font-size:0;line-height:0;">&nbsp;</td></tr>
</table>
</td></tr>
<tr><td align="center" class="em-muted" style="padding:20px 16px 0 16px;${font}color:#78716c;font-size:12px;line-height:1.6;${WRAP}">
${footerLine ? `<div style="margin-bottom:8px;">${footerLine}</div>` : ''}
<div style="font-weight:700;">🌱 ${escapeHtml(orgLine)}</div>
<div style="margin-top:4px;"><a class="em-link" href="${escapeHtml(base)}" style="color:${tone.accentDark};text-decoration:none;font-weight:700;">${escapeHtml(host)}</a></div>
${toEmail ? `<div style="margin-top:6px;">${lang === 'en' ? 'This email was sent to' : 'Tento e-mail byl odeslán na'} <span class="em-text" style="font-weight:700;color:#44403c;">${escapeHtml(toEmail)}</span>.</div>` : ''}
<div style="margin-top:6px;">${escapeHtml(autoLine)}${isInternal ? `<a class="em-link" href="mailto:${TECH_CONTACT}" style="color:${tone.accentDark};text-decoration:none;font-weight:700;">${TECH_CONTACT}</a>` : ''}</div>
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>`;
  return hardenEmailHtml(html);
}

/** Vykreslí šablonu a vždy doplní `text/plain` verzi (pro multipart/alternative). */
export function renderEmailTemplate(key: EmailTemplateKey, vars: any): { subject: string; html: string; text: string } {
  const prev = activeTemplateMeta;
  activeTemplateMeta = EMAIL_TEMPLATE_META[key] || null;
  try {
    const r = renderEmailTemplateHtml(key, vars);
    return { subject: r.subject, html: r.html, text: ensurePlainText(r.text, r.html) };
  } finally {
    activeTemplateMeta = prev;
  }
}

function renderEmailTemplateHtml(key: EmailTemplateKey, vars: any): { subject: string; html: string; text?: string } {
  if (key === 'contact_message') {
    const name = String(vars?.name || '');
    const email = String(vars?.email || '');
    const subjectLine = String(vars?.subject || '').trim();
    const message = String(vars?.message || '');
    const createdAt = vars?.createdAt ? formatDateTimePrague(String(vars.createdAt), 'cs') : '';
    const messageId = String(vars?.messageId || '').trim();

    const subject = `Pupen — Nová zpráva z webu${subjectLine ? `: ${subjectLine}` : ''}`;
    const html = emailDoc({
      subject,
      title: 'Nová zpráva z webu',
      badge: 'Kontakt',
      preheader: subjectLine ? `Nová zpráva: ${subjectLine}` : 'Nová zpráva z webu.',
      introHtml: `<p style="margin:0;">Doručila se nová zpráva z webového formuláře.</p>`,
      contentHtml: `
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="${TABLE_FIXED}"><tr><td class="em-box" bgcolor="#f5f5f4" style="${BOX_STYLE}${WRAP}">
          ${section('Jméno', name)}
          ${section('E‑mail', email)}
          ${subjectLine ? section('Předmět', subjectLine) : ''}
          ${createdAt ? section('Čas', createdAt) : ''}
          ${messageId ? section('ID', messageId) : ''}
          <hr style="border:none; border-top:1px solid #e7e5e4; margin:14px 0;" />
          <div style="font-weight:900; margin:0 0 8px 0;">Zpráva</div>
          <div class="em-secret" style="background:#ffffff; border:1px solid #e7e5e4; border-radius:14px; padding:14px; white-space:pre-wrap;">${escapeHtml(message)}</div>
        </td></tr></table>
        <div style="margin-top:12px; font-size:13px; color:#57534e; font-weight:800;">Odpověď pošlete na ${escapeHtml(email)}.</div>
      `,
    });
    return { subject, html };
  }

  if (key === 'newsletter') {
    const subjectLine = String(vars?.subject || '').trim();
    const content = String(vars?.html || '');
    const preheader = String(vars?.preheader || '').trim();
    const unsubLink = String(vars?.unsubLink || '').trim();
    const preferencesLink = String(vars?.preferencesLink || '').trim();
    const subject = subjectLine ? `Pupen — ${subjectLine}` : 'Pupen — Newsletter';
    const footerHtml = `<div style="margin-top:10px;">Studentský spolek Pupen, z.s.</div>${
      preferencesLink || unsubLink
        ? `<div style="margin-top:8px;">${
            preferencesLink
              ? `<a href="${escapeHtml(preferencesLink)}" style="color:${accentColor()};font-weight:900;text-decoration:none;">Upravit odběr</a>`
              : ''
          }${preferencesLink && unsubLink ? `<span style="display:inline-block;width:12px;">&nbsp;</span>` : ''}${
            unsubLink ? `<a href="${escapeHtml(unsubLink)}" style="color:#78716c;font-weight:900;text-decoration:underline;">Zrušit odběr</a>` : ''
          }</div>`
        : ''
    }`;
    const html = emailDoc({
      subject,
      title: subjectLine || 'Newsletter',
      badge: 'Newsletter',
      preheader,
      contentHtml: content,
      footerHtml,
      lang: 'cs',
    });
    return { subject, html };
  }

  if (key === 'newsletter_doi_confirm') {
    const toEmail = String(vars?.toEmail || '').trim();
    const firstName = String(vars?.firstName || '').trim();
    const confirmUrl = String(vars?.confirmUrl || '').trim();
    const lang = vars?.lang === 'en' ? 'en' : 'cs';
    const subject = lang === 'en' ? 'Pupen — Confirm subscription' : 'Pupen — Potvrďte odběr newsletteru';
    const html = emailDoc({
      subject,
      title: lang === 'en' ? 'Confirm subscription' : 'Potvrďte odběr',
      badge: 'Newsletter',
      preheader: lang === 'en' ? 'One more step to confirm your subscription.' : 'Ještě jeden krok pro potvrzení odběru.',
      introHtml: `<p style="margin:0;">${
        lang === 'en'
          ? `Hello${firstName ? ` ${escapeHtml(firstName)}` : ''}, please confirm your newsletter subscription.`
          : `Dobrý den${firstName ? ` ${escapeHtml(firstName)}` : ''}, potvrďte prosím odběr newsletteru.`
      }</p>`,
      cta: confirmUrl ? { href: confirmUrl, label: lang === 'en' ? 'Confirm' : 'Potvrdit' } : undefined,
      footerText:
        lang === 'en'
          ? 'If you did not request this, you can ignore this email.'
          : 'Pokud jste o odběr nežádali, můžete tento e‑mail ignorovat.',
      toEmail,
      lang,
    });
    return { subject, html };
  }

  if (key === 'trust_box_verify') {
    const toEmail = String(vars?.toEmail || '').trim();
    const firstName = String(vars?.firstName || '').trim();
    const verifyUrl = String(vars?.verifyUrl || '').trim();
    const code = String(vars?.code || '').trim();
    const lang = vars?.lang === 'en' ? 'en' : 'cs';
    const subject = lang === 'en' ? 'Pupen — Trust Box verification' : 'Pupen — Ověření schránky důvěry';
    const html = emailDoc({
      subject,
      title: lang === 'en' ? 'Verify your email' : 'Ověřte svůj e‑mail',
      badge: lang === 'en' ? 'Trust Box' : 'Schránka důvěry',
      preheader: lang === 'en' ? 'Verification code inside.' : 'Uvnitř je ověřovací kód.',
      introHtml: `<p style="margin:0;">${lang === 'en' ? 'To submit a message to the Trust Box, verify your email.' : 'Pro odeslání podnětu do schránky důvěry prosím ověřte svůj e‑mail.'}</p>`,
      contentHtml: `
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="${TABLE_FIXED}"><tr><td class="em-box" bgcolor="#f5f5f4" style="${BOX_STYLE}${WRAP}">
          <div style="font-weight:900; font-size:13px; color:#44403c; margin-bottom:10px;">${lang === 'en' ? 'Hello' : 'Dobrý den'}${firstName ? ` ${escapeHtml(firstName)}` : ''}</div>
          ${code ? `<div style="margin:10px 0; font-weight:900;">${escapeHtml(lang === 'en' ? 'Code' : 'Kód')}:</div><div class="em-secret" style="display:inline-block; background:#ffffff; border:1px solid #e7e5e4; border-radius:14px; padding:10px 12px; font-weight:950; letter-spacing:0.22em; font-size:18px;">${escapeHtml(code)}</div>` : ''}
          <div style="margin-top:14px; font-size:12px; line-height:1.5; color:#57534e; font-weight:800;">${
            lang === 'en'
              ? 'If you cannot find this email, check your spam/junk folder.'
              : 'Pokud e‑mail nevidíte, zkontrolujte Nevyžádanou poštu / Spam.'
          }</div>
        </td></tr></table>
      `,
      cta: verifyUrl ? { href: verifyUrl, label: lang === 'en' ? 'Verify' : 'Ověřit' } : undefined,
      toEmail,
      lang,
    });
    return { subject, html };
  }

  if (key === 'trust_box_confirm') {
    const toEmail = String(vars?.toEmail || '').trim();
    const firstName = String(vars?.firstName || '').trim();
    const threadUrl = String(vars?.threadUrl || '').trim();
    const followupCode = String(vars?.followupCode || '').trim();
    const lang = vars?.lang === 'en' ? 'en' : 'cs';
    const subject = lang === 'en' ? 'Pupen — Trust Box received' : 'Pupen — Schránka důvěry: přijato';
    const html = emailDoc({
      subject,
      title: lang === 'en' ? 'Thank you' : 'Děkujeme za důvěru',
      badge: lang === 'en' ? 'Trust Box' : 'Schránka důvěry',
      preheader: lang === 'en' ? 'We received your report.' : 'Váš podnět byl přijat.',
      introHtml: `<p style="margin:0;">${lang === 'en' ? 'Hello' : 'Dobrý den'}${firstName ? ` ${escapeHtml(firstName)}` : ''}, ${lang === 'en' ? 'your message was received.' : 'váš podnět byl přijat.'}</p>`,
      contentHtml: followupCode
        ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="${TABLE_FIXED}"><tr><td class="em-box" bgcolor="#f5f5f4" style="${BOX_STYLE}${WRAP}">
            <div style="font-weight:900;margin:0 0 10px 0;">${escapeHtml(lang === 'en' ? 'Access code' : 'Přístupový kód')}</div>
            <div class="em-secret" style="display:inline-block;background:#ffffff;border:1px solid #e7e5e4;border-radius:14px;padding:10px 12px;font-weight:950;letter-spacing:0.22em;font-size:18px;">${escapeHtml(
              followupCode,
            )}</div>
            <div style="margin-top:12px;font-size:12px;line-height:1.5;color:#57534e;font-weight:800;">${
              lang === 'en'
                ? 'You can use this code to open the thread later.'
                : 'Tento kód můžete použít pro návrat do ticketu později.'
            }</div>
          </td></tr></table>`
        : '',
      cta: threadUrl ? { href: threadUrl, label: lang === 'en' ? 'Open thread' : 'Otevřít vlákno' } : undefined,
      toEmail,
      lang,
    });
    return { subject, html };
  }

  if (key === 'trust_box_admin_reply') {
    const toEmail = String(vars?.toEmail || '').trim();
    const firstName = String(vars?.firstName || '').trim();
    const threadUrl = String(vars?.threadUrl || '').trim();
    const authorName = String(vars?.authorName || '').trim();
    const lang = vars?.lang === 'en' ? 'en' : 'cs';
    const subject = lang === 'en' ? 'Pupen — Trust Box update' : 'Pupen — Schránka důvěry: nová zpráva';
    const html = emailDoc({
      subject,
      title: lang === 'en' ? 'New message' : 'Nová zpráva',
      badge: lang === 'en' ? 'Trust Box' : 'Schránka důvěry',
      preheader: lang === 'en' ? 'There is a new message in your thread.' : 'Ve vlákně je nová zpráva.',
      introHtml: `<p style="margin:0;">${lang === 'en' ? 'Hello' : 'Dobrý den'}${firstName ? ` ${escapeHtml(firstName)}` : ''}, ${lang === 'en' ? 'there is a new message in your Trust Box thread.' : 've vašem vlákně schránky důvěry je nová zpráva.'}</p>`,
      contentHtml: authorName
        ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="${TABLE_FIXED}"><tr><td class="em-box" bgcolor="#f5f5f4" style="${BOX_STYLE}${WRAP}font-weight:900; color:#57534e; font-size:13px;">${escapeHtml(lang === 'en' ? 'Replied by' : 'Odpověděl')}: ${escapeHtml(authorName)}</td></tr></table>`
        : '',
      cta: threadUrl ? { href: threadUrl, label: lang === 'en' ? 'Open thread' : 'Otevřít vlákno' } : undefined,
      toEmail,
      lang,
    });
    return { subject, html };
  }

  if (key === 'admin_password') {
    const firstName = vars?.firstName ? String(vars.firstName) : '';
    const firstNameVoc = csVocativeFirstName(firstName);
    const password = String(vars?.password || '');
    const loginUrl = `${getPublicBaseUrl()}/cs/login`;
    const subject = 'Pupen — Přístup do administrace';
    const html = emailDoc({
      subject,
      title: 'Přístup do administrace',
      badge: 'Admin · Bezpečnost',
      preheader: 'Dočasné heslo pro první přihlášení do Pupen Control.',
      introHtml: `<p style="margin:0;">Ahoj${firstNameVoc ? ` ${escapeHtml(firstNameVoc)}` : ''}! Byl ti zřízen přístup do administrace <strong>Pupen Control</strong>. Níže je dočasné heslo pro první přihlášení.</p>`,
      contentHtml: `
        ${secretCard('Dočasné heslo', password, 'Po přihlášení si heslo ihned změňte.', 'amber')}
        ${spacer(12)}
        ${box(
          `<div class="em-text" style="font-weight:800;margin:0 0 6px 0;color:#1c1917;">🔐 Bezpečnostní doporučení</div>
           <div class="em-muted" style="font-size:13px;line-height:1.6;color:#57534e;">• Heslo nikomu nepřeposílejte a e-mail po změně hesla smažte.<br/>• Zapněte si dvoufázové ověření (TOTP) nebo Passkey v sekci Zabezpečení.<br/>• Pokud jste o přístup nežádali, kontaktujte tech@pupen.org.</div>`,
          { tone: 'amber' },
        )}
      `,
      cta: { href: loginUrl, label: 'Přihlásit se' },
      footerText: 'Tento e-mail obsahuje citlivé údaje – nepřeposílejte ho.',
      lang: 'cs',
    });
    return { subject, html };
  }

  if (key === 'password_reset') {
    const lang = vars?.lang === 'en' ? 'en' : 'cs';
    const resetUrl = String(vars?.resetUrl || '');
    const email = String(vars?.email || '').trim();
    const isEn = lang === 'en';
    const subject = isEn ? 'Pupen — Password reset' : 'Pupen — Obnova hesla';
    const html = emailDoc({
      subject,
      title: isEn ? 'Reset your password' : 'Obnova hesla',
      badge: isEn ? 'Security' : 'Bezpečnost',
      preheader: isEn ? 'Use the button inside to set a new password. The link is valid for a limited time.' : 'Tlačítkem v e-mailu si nastavíte nové heslo. Odkaz má omezenou platnost.',
      introHtml: `<p style="margin:0;">${escapeHtml(
        isEn
          ? 'We received a request to reset the password for your Pupen account. Click the button below and choose a new password.'
          : 'Obdrželi jsme žádost o obnovu hesla k vašemu účtu Pupen. Klikněte na tlačítko níže a zvolte si nové heslo.',
      )}</p>`,
      contentHtml: box(
        `${email ? section(isEn ? 'Account' : 'Účet', email) : ''}
         ${section(isEn ? 'Link validity' : 'Platnost odkazu', isEn ? 'one-time, limited time (usually 1 hour)' : 'jednorázový, omezená doba (obvykle 1 hodina)')}
         <div class="em-muted" style="margin-top:10px;font-size:13px;line-height:1.6;color:#57534e;">${escapeHtml(
           isEn
             ? 'If you did not request a password reset, ignore this email – your password stays unchanged. Never share this link with anyone.'
             : 'Pokud jste o obnovu hesla nežádali, e-mail ignorujte – heslo zůstane beze změny. Odkaz nikomu nepřeposílejte.',
         )}</div>`,
        { tone: 'amber' },
      ),
      cta: resetUrl ? { href: resetUrl, label: isEn ? 'Set a new password' : 'Nastavit nové heslo' } : undefined,
      toEmail: email,
      lang,
    });
    return { subject, html };
  }

  if (key === 'security_notification') {
    const lang = vars?.lang === 'en' ? 'en' : 'cs';
    const labelCs = String(vars?.eventLabelCs || 'Změna zabezpečení účtu');
    const labelEn = String(vars?.eventLabelEn || 'Account security change');
    const occurredAtRaw = String(vars?.occurredAt || '');
    const occurredCs = occurredAtRaw ? formatDateTimePrague(occurredAtRaw, 'cs') : '';
    const occurredEn = occurredAtRaw ? formatDateTimePrague(occurredAtRaw, 'en') : '';
    const ip = String(vars?.ip || '').trim();
    const ua = String(vars?.userAgent || '').trim().slice(0, 200);
    const detailCs = String(vars?.detailCs || '').trim();
    const detailEn = String(vars?.detailEn || '').trim();
    const securityUrl = String(vars?.securityUrl || '').trim();
    const subject =
      lang === 'en'
        ? `Pupen — Security alert: ${labelEn} / ${labelCs}`
        : `Pupen — Bezpečnostní upozornění: ${labelCs} / ${labelEn}`;
    const block = (l: 'cs' | 'en') => {
      const isEn = l === 'en';
      const label = isEn ? labelEn : labelCs;
      const detail = isEn ? detailEn : detailCs;
      const when = isEn ? occurredEn : occurredCs;
      return `
        ${spacer(12)}<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="${TABLE_FIXED}"><tr><td class="em-box" bgcolor="#f5f5f4" style="${BOX_STYLE}${WRAP}">
          <div class="em-muted" style="font-size:11px;font-weight:800;letter-spacing:0.14em;text-transform:uppercase;color:#78716c;margin:0 0 8px 0;">${isEn ? '🇬🇧 English' : '🇨🇿 Česky'}</div>
          <p style="margin:0 0 8px 0;">${escapeHtml(
            isEn
              ? 'A security-relevant change was just made to your Pupen account:'
              : 'Na vašem účtu Pupen byla právě provedena bezpečnostní změna:',
          )}</p>
          ${section(isEn ? 'Event' : 'Událost', label)}
          ${detail ? section(isEn ? 'Detail' : 'Podrobnosti', detail) : ''}
          ${when ? section(isEn ? 'Time' : 'Čas', when) : ''}
          ${ip ? section('IP', ip) : ''}
          ${ua ? section(isEn ? 'Device' : 'Zařízení', ua) : ''}
          <div style="margin-top:12px;padding:10px 12px;border-radius:12px;background:#fef2f2;border:1px solid #fecaca;font-size:13px;line-height:1.5;color:#991b1b;font-weight:800;">⚠️ ${escapeHtml(
            isEn
              ? 'If this was not you, reset your password immediately and contact us at tech@pupen.org.'
              : 'Pokud jste to nebyli vy, okamžitě si změňte heslo a kontaktujte nás na tech@pupen.org.',
          )}</div>
        </td></tr></table>`;
    };
    const order: Array<'cs' | 'en'> = lang === 'en' ? ['en', 'cs'] : ['cs', 'en'];
    const html = emailDoc({
      subject,
      title: lang === 'en' ? `Security alert: ${labelEn}` : `Bezpečnostní upozornění: ${labelCs}`,
      badge: lang === 'en' ? 'Security' : 'Bezpečnost',
      preheader: lang === 'en' ? `${labelEn} – check that it was you.` : `${labelCs} – ověřte, že jste to byli vy.`,
      contentHtml: order.map(block).join(''),
      cta: securityUrl ? { href: securityUrl, label: lang === 'en' ? 'Review account security' : 'Zkontrolovat zabezpečení' } : undefined,
      toEmail: String(vars?.email || ''),
      lang,
    });
    return { subject, html };
  }

  if (key === 'member_access') {
    const lang = vars?.lang === 'en' ? 'en' : 'cs';
    const firstName = vars?.firstName ? String(vars.firstName) : '';
    const firstNameCs = lang === 'cs' ? csVocativeFirstName(firstName) : firstName;
    const toEmail = String(vars?.toEmail || vars?.email || '');
    const actionUrl = String(vars?.actionUrl || '');

    const subject = lang === 'en' ? 'Pupen — Access approved' : 'Pupen — Přístup schválen';
    const title = lang === 'en' ? 'Your access is approved' : 'Váš přístup je schválen';
    const intro =
      lang === 'en'
        ? `Hello${firstName ? ` ${escapeHtml(firstName)}` : ''}, your access to Pupen has been approved.`
        : `Ahoj${firstNameCs ? ` ${escapeHtml(firstNameCs)}` : ''}, tvůj přístup do systému Pupen byl schválen.`;
    const cta = lang === 'en' ? 'Set password and sign in' : 'Nastavit heslo a přihlásit se';
    const note =
      lang === 'en'
        ? 'If you already have a password, you can still use this link to set a new one.'
        : 'Pokud už heslo máš, tímto odkazem si ho můžeš případně znovu nastavit.';

    const html = emailDoc({
      subject,
      title,
      badge: lang === 'en' ? 'Member' : 'Člen',
      preheader: lang === 'en' ? 'Your access is approved.' : 'Váš přístup je schválen.',
      introHtml: `<p style="margin:0;">${intro}</p>`,
      cta: actionUrl ? { href: actionUrl, label: cta } : undefined,
      contentHtml: `<div style="margin-top:12px; font-size:12px; color:#78716c; font-weight:800;">${escapeHtml(note)}</div>`,
      toEmail,
      lang,
    });
    return { subject, html };
  }

  if (key === 'member_welcome') {
    const lang = vars?.lang === 'en' ? 'en' : 'cs';
    const firstName = vars?.firstName ? String(vars.firstName) : '';
    const firstNameCs = lang === 'cs' ? csVocativeFirstName(firstName) : firstName;
    const toEmail = String(vars?.toEmail || vars?.email || '');

    const subject = lang === 'en' ? 'Pupen — Welcome' : 'Pupen — Vítej';
    const title = lang === 'en' ? 'Welcome to Pupen' : 'Vítej v Pupen';
    const intro =
      lang === 'en'
        ? `Hello${firstName ? ` ${escapeHtml(firstName)}` : ''}! Your membership was approved.`
        : `Ahoj${firstNameCs ? ` ${escapeHtml(firstNameCs)}` : ''}! Tvoje členství bylo schváleno.`;
    const body =
      lang === 'en'
        ? 'You can now access the member portal and stay updated.'
        : 'Můžeš teď využívat členský portál a mít přehled o dění.';

    const html = emailDoc({
      subject,
      title,
      badge: lang === 'en' ? 'Member' : 'Člen',
      preheader: lang === 'en' ? 'Welcome to Pupen.' : 'Vítej v Pupen.',
      introHtml: `<p style="margin:0;">${intro}</p>`,
      contentHtml: `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="${TABLE_FIXED}"><tr><td class="em-box" bgcolor="#f5f5f4" style="${BOX_STYLE}${WRAP}font-weight:800;">${escapeHtml(body)}</td></tr></table>`,
      toEmail,
      lang,
    });
    return { subject, html };
  }

  if (key === 'application_received') {
    const lang = vars?.lang === 'en' ? 'en' : 'cs';
    const firstName = vars?.firstName ? String(vars.firstName) : '';
    const firstNameCs = lang === 'cs' ? csVocativeFirstName(firstName) : firstName;
    const toEmail = String(vars?.toEmail || vars?.email || '');

    const subject = lang === 'en' ? 'Pupen — Application received' : 'Pupen — Přihláška přijata';
    const title = lang === 'en' ? 'We received your application' : 'Přihláška dorazila';
    const intro =
      lang === 'en'
        ? `Hello${firstName ? ` ${escapeHtml(firstName)}` : ''}, thank you! We received your application.`
        : `Ahoj${firstNameCs ? ` ${escapeHtml(firstNameCs)}` : ''}, díky! Přihláška k nám dorazila.`;
    const body =
      lang === 'en'
        ? 'We will review it and then email you the result. After approval you will get access to the member portal.'
        : 'Přihlášku zkontrolujeme a výsledek pošleme e-mailem. Po schválení přijde i přístup do členského portálu.';

    const html = emailDoc({
      subject,
      title,
      badge: lang === 'en' ? 'Application' : 'Přihláška',
      preheader: lang === 'en' ? 'We received your application.' : 'Přihláška dorazila.',
      introHtml: `<p style="margin:0;">${intro}</p>`,
      contentHtml: `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="${TABLE_FIXED}"><tr><td class="em-box" bgcolor="#f5f5f4" style="${BOX_STYLE}${WRAP}font-weight:800;">${escapeHtml(body)}</td></tr></table>`,
      toEmail,
      lang,
    });
    return { subject, html };
  }

  if (key === 'application_new_admin') {
    const lang = vars?.lang === 'en' ? 'en' : 'cs';
    const firstName = vars?.firstName ? String(vars.firstName) : '';
    const lastName = vars?.lastName ? String(vars.lastName) : '';
    const toEmail = String(vars?.toEmail || vars?.email || '');
    const membershipType = String(vars?.membershipType || '');
    const adminLink = String(vars?.adminLink || '');

    const subject = lang === 'en' ? 'Pupen Control — New application' : 'Pupen Control — Nová přihláška';
    const title = lang === 'en' ? 'New application submitted' : 'Byla podána nová přihláška';
    const fullName = `${String(firstName || '').trim()} ${String(lastName || '').trim()}`.trim();

    const html = emailDoc({
      subject,
      title,
      badge: 'Admin',
      preheader: lang === 'en' ? 'A new application was submitted.' : 'Byla podána nová přihláška.',
      contentHtml: `
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="${TABLE_FIXED}"><tr><td class="em-box" bgcolor="#f5f5f4" style="${BOX_STYLE}${WRAP}">
          ${fullName ? section(lang === 'en' ? 'Name' : 'Jméno', fullName) : ''}
          ${toEmail ? section('E-mail', toEmail) : ''}
          ${membershipType ? section(lang === 'en' ? 'Type' : 'Typ', membershipType) : ''}
        </td></tr></table>
      `,
      cta: adminLink ? { href: adminLink, label: lang === 'en' ? 'Open in admin' : 'Otevřít v administraci' } : undefined,
      lang,
    });
    return { subject, html };
  }

  if (key === 'application_approved_access') {
    const lang = vars?.lang === 'en' ? 'en' : 'cs';
    const firstName = vars?.firstName ? String(vars.firstName) : '';
    const firstNameCs = lang === 'cs' ? csVocativeFirstName(firstName) : firstName;
    const toEmail = String(vars?.toEmail || vars?.email || '');
    const actionUrl = String(vars?.actionUrl || '');
    const pdfUrl = String(vars?.pdfUrl || '');

    const subject = lang === 'en' ? 'Pupen — Application approved' : 'Pupen — Přihláška schválena';
    const title = lang === 'en' ? 'Welcome to Pupen' : 'Vítej v Pupen';
    const intro =
      lang === 'en'
        ? `Hello${firstName ? ` ${escapeHtml(firstName)}` : ''}, your application was approved.`
        : `Ahoj${firstNameCs ? ` ${escapeHtml(firstNameCs)}` : ''}, tvoje přihláška byla schválena.`;
    const cta = lang === 'en' ? 'Set password and sign in' : 'Nastavit heslo a přihlásit se';
    const pdfLabel = lang === 'en' ? 'Download application PDF' : 'Stáhnout PDF přihlášky';

    const html = emailDoc({
      subject,
      title,
      badge: lang === 'en' ? 'Application' : 'Přihláška',
      preheader: lang === 'en' ? 'Application approved.' : 'Přihláška schválena.',
      introHtml: `<p style="margin:0;">${intro}</p>`,
      cta: actionUrl ? { href: actionUrl, label: cta } : undefined,
      secondaryCta: pdfUrl ? { href: pdfUrl, label: pdfLabel } : undefined,
      toEmail,
      lang,
    });
    return { subject, html };
  }

  if (key === 'application_status') {
    const lang = vars?.lang === 'en' ? 'en' : 'cs';
    const firstName = vars?.firstName ? String(vars.firstName) : '';
    const firstNameCs = lang === 'cs' ? csVocativeFirstName(firstName) : firstName;
    const toEmail = String(vars?.toEmail || vars?.email || '');
    const status = String(vars?.status || 'pending').trim();
    const reason = String(vars?.reason || '').trim();
    const pdfUrl = String(vars?.pdfUrl || '').trim();

    const statusLabel =
      status === 'approved'
        ? lang === 'en'
          ? 'Approved'
          : 'Schváleno'
        : status === 'rejected'
          ? lang === 'en'
            ? 'Rejected'
            : 'Odmítnuto'
          : lang === 'en'
            ? 'Pending'
            : 'Čeká';

    const subject =
      status === 'approved'
        ? lang === 'en'
          ? 'Pupen — Application approved'
          : 'Pupen — Přihláška schválena'
        : status === 'rejected'
          ? lang === 'en'
            ? 'Pupen — Application rejected'
            : 'Pupen — Přihláška zamítnuta'
          : lang === 'en'
            ? 'Pupen — Application update'
            : 'Pupen — Změna stavu přihlášky';

    const title = lang === 'en' ? 'Application status update' : 'Změna stavu přihlášky';
    const intro =
      lang === 'en'
        ? `Hello${firstName ? ` ${escapeHtml(firstName)}` : ''}, the status of your application has changed.`
        : `Ahoj${firstNameCs ? ` ${escapeHtml(firstNameCs)}` : ''}, změnil se stav tvé přihlášky.`;
    const hint =
      status === 'approved'
        ? lang === 'en'
          ? 'You will receive access instructions separately.'
          : 'Pokyny k přístupu přijdou v samostatném e-mailu.'
        : status === 'rejected'
          ? lang === 'en'
            ? 'If you have questions, reply to this email.'
            : 'Pokud máte dotazy, odpovězte na tento e-mail.'
          : lang === 'en'
            ? 'We will contact you after review.'
            : 'Po posouzení vás budeme kontaktovat.';

    const html = emailDoc({
      subject,
      title,
      badge: lang === 'en' ? 'Application' : 'Přihláška',
      preheader: `${lang === 'en' ? 'Status' : 'Stav'}: ${statusLabel}`,
      introHtml: `<p style="margin:0;">${intro}</p>`,
      secondaryCta: pdfUrl
        ? {
            href: pdfUrl,
            label: lang === 'en' ? 'Download application PDF' : 'Stáhnout PDF přihlášky',
          }
        : undefined,
      contentHtml: `
        ${box(
          `${section(lang === 'en' ? 'Status' : 'Stav', `${status === 'approved' ? '✅' : status === 'rejected' ? '✖️' : '⏳'} ${statusLabel}`)}
           ${reason ? section(lang === 'en' ? 'Reason' : 'Důvod', reason) : ''}
           ${note(hint)}`,
          { tone: 'membership' },
        )}
      `,
      toEmail,
      lang,
    });
    return { subject, html };
  }

  if (key === 'application_status_admin') {
    const lang = vars?.lang === 'en' ? 'en' : 'cs';
    const firstName = vars?.firstName ? String(vars.firstName) : '';
    const lastName = vars?.lastName ? String(vars.lastName) : '';
    const toEmail = String(vars?.toEmail || vars?.email || '');
    const status = String(vars?.status || 'pending').trim();
    const reason = String(vars?.reason || '').trim();
    const adminLink = String(vars?.adminLink || '').trim();

    const statusLabel =
      status === 'approved'
        ? lang === 'en'
          ? 'Approved'
          : 'Schváleno'
        : status === 'rejected'
          ? lang === 'en'
            ? 'Rejected'
            : 'Zamítnuto'
          : lang === 'en'
            ? 'Pending'
            : 'Čeká';

    const subject = lang === 'en' ? 'Pupen Control — Application status changed' : 'Pupen Control — Změna stavu přihlášky';
    const title = lang === 'en' ? 'Application status changed' : 'Změna stavu přihlášky';
    const fullName = `${String(firstName || '').trim()} ${String(lastName || '').trim()}`.trim();

    const html = emailDoc({
      subject,
      title,
      badge: 'Admin',
      preheader: `${lang === 'en' ? 'Status' : 'Stav'}: ${statusLabel}`,
      contentHtml: `
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="${TABLE_FIXED}"><tr><td class="em-box" bgcolor="#f5f5f4" style="${BOX_STYLE}${WRAP}">
          ${fullName ? section(lang === 'en' ? 'Name' : 'Jméno', fullName) : ''}
          ${toEmail ? section('E-mail', toEmail) : ''}
          ${section(lang === 'en' ? 'Status' : 'Stav', statusLabel)}
          ${reason ? section(lang === 'en' ? 'Reason' : 'Důvod', reason) : ''}
        </td></tr></table>
      `,
      cta: adminLink ? { href: adminLink, label: lang === 'en' ? 'Open in admin' : 'Otevřít v administraci' } : undefined,
      lang,
    });
    return { subject, html };
  }

  if (key === 'membership_expiry') {
    const lang = vars?.lang === 'en' ? 'en' : 'cs';
    const firstName = vars?.firstName ? String(vars.firstName) : '';
    const firstNameCs = lang === 'cs' ? csVocativeFirstName(firstName) : firstName;
    const toEmail = String(vars?.toEmail || vars?.email || '');
    const daysLeft = typeof vars?.daysLeft === 'number' ? vars.daysLeft : Number(vars?.daysLeft || 0);
    const dateStr = vars?.expiresAt ? formatDatePrague(String(vars.expiresAt), lang) : '';

    const isExpired = daysLeft < 0;
    const subject = isExpired
      ? lang === 'en'
        ? 'Pupen — Membership expired'
        : 'Pupen — Členství vypršelo'
      : lang === 'en'
        ? 'Pupen — Membership expires soon'
        : 'Pupen — Členství brzy vyprší';
    const title = isExpired ? (lang === 'en' ? 'Membership expired' : 'Členství vypršelo') : (lang === 'en' ? 'Membership expires soon' : 'Členství brzy vyprší');
    const intro = isExpired
      ? lang === 'en'
        ? `Hello${firstName ? ` ${escapeHtml(firstName)}` : ''}, your membership has expired.`
        : `Ahoj${firstNameCs ? ` ${escapeHtml(firstNameCs)}` : ''}, tvoje členství vypršelo.`
      : lang === 'en'
        ? `Hello${firstName ? ` ${escapeHtml(firstName)}` : ''}, your membership will expire soon.`
        : `Ahoj${firstNameCs ? ` ${escapeHtml(firstNameCs)}` : ''}, tvoje členství brzy vyprší.`;
    const body = dateStr
      ? isExpired
        ? lang === 'en'
          ? `Expiration date: ${escapeHtml(dateStr)}`
          : `Datum expirace: ${escapeHtml(dateStr)}`
        : lang === 'en'
          ? `Expiration date: ${escapeHtml(dateStr)}`
          : `Datum expirace: ${escapeHtml(dateStr)}`
      : '';
    const hint =
      lang === 'en'
        ? 'If you have questions about renewal, reply to this email.'
        : 'Pokud máte dotazy k prodloužení, odpovězte na tento e-mail.';

    const html = emailDoc({
      subject,
      title,
      badge: lang === 'en' ? 'Membership' : 'Členství',
      preheader: isExpired ? (lang === 'en' ? 'Membership expired.' : 'Členství vypršelo.') : (lang === 'en' ? 'Membership expires soon.' : 'Členství brzy vyprší.'),
      introHtml: `<p style="margin:0;">${intro}</p>`,
      contentHtml: `
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="${TABLE_FIXED}"><tr><td class="em-box" bgcolor="#f5f5f4" style="${BOX_STYLE}${WRAP}">
          ${body ? `<div style="font-weight:900;">${body}</div>` : ''}
          ${daysLeft >= 0 ? `<div style="margin-top:10px; font-size:12px; color:#78716c; font-weight:900;">${escapeHtml(lang === 'en' ? `Days left: ${Math.ceil(daysLeft)}` : `Zbývá dní: ${Math.ceil(daysLeft)}`)}</div>` : ''}
          <div style="margin-top:12px; font-size:12px; color:#78716c; font-weight:800;">${escapeHtml(hint)}</div>
        </td></tr></table>
      `,
      toEmail,
      lang,
    });
    return { subject, html };
  }

  if (key === 'billing_invoice_sent') {
    const lang = vars?.lang === 'en' ? 'en' : 'cs';
    const toEmail = String(vars?.toEmail || '').trim();
    const buyerName = String(vars?.buyerName || '').trim();
    const invoiceNumber = String(vars?.invoiceNumber || '').trim();
    const vs = String(vars?.vs || '').trim();
    const currency = String(vars?.currency || 'CZK').trim() || 'CZK';
    const total = vars?.total != null && vars?.total !== '' ? String(vars.total) : '';
    const dueDate = String(vars?.dueDate || '').trim();
    const pdfUrl = String(vars?.pdfUrl || '').trim();

    const subject = lang === 'en' ? 'Pupen — Invoice' : 'Pupen — Faktura';
    const title = lang === 'en' ? 'Invoice' : 'Faktura';

    const html = emailDoc({
      subject,
      title,
      badge: lang === 'en' ? 'Invoice' : 'Faktura',
      preheader: invoiceNumber ? `${lang === 'en' ? 'Invoice' : 'Faktura'} ${invoiceNumber}` : title,
      introHtml: `<p style="margin:0;">${
        lang === 'en'
          ? `Hello${buyerName ? ` ${escapeHtml(buyerName)}` : ''}, your invoice is ready.`
          : `Dobrý den${buyerName ? ` ${escapeHtml(buyerName)}` : ''}, vaše faktura je připravena.`
      }</p>`,
      contentHtml: `
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="${TABLE_FIXED}"><tr><td class="em-box" bgcolor="#f5f5f4" style="${BOX_STYLE}${WRAP}">
          ${invoiceNumber ? section(lang === 'en' ? 'Invoice number' : 'Číslo faktury', invoiceNumber) : ''}
          ${vs ? section('VS', vs) : ''}
          ${total ? section(lang === 'en' ? 'Total' : 'Celkem', `${total} ${currency}`) : ''}
          ${dueDate ? section(lang === 'en' ? 'Due date' : 'Splatnost', dueDate) : ''}
          ${pdfUrl ? `<p style="margin: 14px 0 0 0; font-weight:900;"><a href="${escapeHtml(pdfUrl)}" style="color:${accentColor()};text-decoration:underline;">${escapeHtml(lang === 'en' ? 'Download PDF' : 'Stáhnout PDF')}</a></p>` : ''}
        </td></tr></table>
      `,
      toEmail,
      lang,
    });
    return { subject, html };
  }

  if (key === 'invoice_paid') {
    const lang = vars?.lang === 'en' ? 'en' : 'cs';
    const toEmail = String(vars?.toEmail || '').trim();
    const buyerName = String(vars?.buyerName || '').trim();
    const invoiceNumber = String(vars?.invoiceNumber || '').trim();
    const vs = String(vars?.vs || '').trim();
    const currency = String(vars?.currency || 'CZK').trim() || 'CZK';
    const total = vars?.total != null && vars?.total !== '' ? String(vars.total) : '';

    const subject = lang === 'en' ? 'Pupen — Invoice paid' : 'Pupen — Faktura uhrazena';
    const title = lang === 'en' ? 'Invoice paid' : 'Faktura uhrazena';

    const html = emailDoc({
      subject,
      title,
      badge: lang === 'en' ? 'Invoice' : 'Faktura',
      preheader: invoiceNumber ? `${lang === 'en' ? 'Invoice' : 'Faktura'} ${invoiceNumber}` : title,
      introHtml: `<p style="margin:0;">${
        lang === 'en'
          ? `Hello${buyerName ? ` ${escapeHtml(buyerName)}` : ''}, your invoice has been paid.`
          : `Dobrý den${buyerName ? ` ${escapeHtml(buyerName)}` : ''}, vaše faktura byla uhrazena.`
      }</p>`,
      contentHtml: `
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="${TABLE_FIXED}"><tr><td class="em-box" bgcolor="#f5f5f4" style="${BOX_STYLE}${WRAP}">
          ${invoiceNumber ? section(lang === 'en' ? 'Invoice number' : 'Číslo faktury', invoiceNumber) : ''}
          ${vs ? section('VS', vs) : ''}
          ${total ? section(lang === 'en' ? 'Total' : 'Celkem', `${total} ${currency}`) : ''}
        </td></tr></table>
      `,
      toEmail,
      lang,
    });
    return { subject, html };
  }

  if (key === 'invoice_request') {
    const rsvpId = String(vars?.rsvpId || '');
    const eventTitle = String(vars?.eventTitle || '');
    const buyerType = vars?.buyerType === 'company' ? 'Firma' : 'Osoba';
    const subject = `Žádost o fakturu: ${eventTitle} (${rsvpId})`;
    const html = emailDoc({
      subject,
      title: 'Žádost o fakturu',
      badge: 'Finance',
      preheader: `Žádost o fakturu: ${eventTitle}`,
      contentHtml: `
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="${TABLE_FIXED}"><tr><td class="em-box" bgcolor="#f5f5f4" style="${BOX_STYLE}${WRAP}">
          <div style="font-weight:950; font-size:16px; margin-bottom:10px;">${escapeHtml(eventTitle)}</div>
          ${section('RSVP ID', rsvpId)}
          ${vars?.eventId ? section('Event ID', vars.eventId) : ''}
          ${section('Kontakt', vars?.email)}
          <hr style="border:none; border-top:1px solid #e7e5e4; margin:14px 0;" />
          ${section('Typ odběratele', buyerType)}
          ${section('Název / jméno', vars?.buyerName)}
          ${section('Adresa', vars?.buyerAddress)}
          ${vars?.buyerType === 'company' ? `${section('IČO', vars?.ico || '-')}${section('DIČ', vars?.dic || '-')}` : ''}
          ${vars?.note ? `<hr style="border:none; border-top:1px solid #e7e5e4; margin:14px 0;" />${section('Poznámka', vars?.note)}` : ''}
        </td></tr></table>
      `,
      footerText: 'Tento e‑mail byl odeslán automaticky systémem Pupen.',
      lang: 'cs',
    });
    return { subject, html };
  }

  if (key === 'refund_request') {
    const rsvpId = String(vars?.rsvpId || '');
    const eventTitle = String(vars?.eventTitle || '');
    const reason = String(vars?.reason || '');
    const subject = `Žádost o refund: ${eventTitle} (${rsvpId})`;
    const html = emailDoc({
      subject,
      title: 'Žádost o refund',
      badge: 'Finance',
      preheader: `Žádost o refund: ${eventTitle}`,
      contentHtml: `
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="${TABLE_FIXED}"><tr><td class="em-box" bgcolor="#f5f5f4" style="${BOX_STYLE}${WRAP}">
          <div style="font-weight:950; font-size:16px; margin-bottom:10px;">${escapeHtml(eventTitle)}</div>
          ${section('RSVP ID', rsvpId)}
          ${vars?.eventId ? section('Event ID', vars.eventId) : ''}
          ${section('Kontakt', vars?.email)}
          <hr style="border:none; border-top:1px solid #e7e5e4; margin:14px 0;" />
          ${section('Důvod', reason)}
          ${vars?.note ? `<hr style="border:none; border-top:1px solid #e7e5e4; margin:14px 0;" />${section('Poznámka', vars?.note)}` : ''}
        </td></tr></table>
      `,
      footerText: 'Tento e‑mail byl odeslán automaticky systémem Pupen.',
      lang: 'cs',
    });
    return { subject, html };
  }

  if (key === 'refund_status') {
    const refundLogId = String(vars?.refundLogId || '');
    const rsvpId = String(vars?.rsvpId || '');
    const eventTitle = String(vars?.eventTitle || '');
    const status = String(vars?.status || '');
    const amount = vars?.amount != null && vars?.amount !== '' ? String(vars.amount) : '';
    const currency = String(vars?.currency || 'CZK');
    const note = vars?.note ? String(vars.note) : '';

    const statusLabel =
      status === 'approved' ? 'Schváleno' : status === 'denied' ? 'Zamítnuto' : status === 'paid' ? 'Vyplaceno' : status;

    const subject = `Refund – ${statusLabel}: ${eventTitle}`;
    const html = emailDoc({
      subject,
      title: 'Refund – změna stavu',
      badge: 'Finance',
      preheader: `${statusLabel}: ${eventTitle}`,
      contentHtml: `
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="${TABLE_FIXED}"><tr><td class="em-box" bgcolor="#f5f5f4" style="${BOX_STYLE}${WRAP}">
          <div style="font-weight:950; font-size:16px; margin-bottom:10px;">${escapeHtml(eventTitle)}</div>
          ${refundLogId ? section('Žádost ID', refundLogId) : ''}
          ${rsvpId ? section('RSVP ID', rsvpId) : ''}
          ${vars?.eventId ? section('Event ID', vars.eventId) : ''}
          <hr style="border:none; border-top:1px solid #e7e5e4; margin:14px 0;" />
          ${section('Stav', statusLabel)}
          ${amount ? section('Částka', `${amount} ${currency}`) : ''}
          ${note ? `<hr style="border:none; border-top:1px solid #e7e5e4; margin:14px 0;" />${section('Poznámka', note)}` : ''}
        </td></tr></table>
      `,
      footerText: 'Tento e‑mail byl odeslán automaticky systémem Pupen.',
      lang: 'cs',
    });
    return { subject, html };
  }

  if (key === 'rsvp_payment_reminder') {
    const lang = vars?.lang === 'en' ? 'en' : 'cs';
    const email = String(vars?.email || '').trim();
    const name = String(vars?.name || email).trim();
    const eventTitle = String(vars?.eventTitle || '').trim();
    const bankAccount = String(vars?.bankAccount || '').trim();
    const vs = String(vars?.vs || '').trim();
    const dueDate = String(vars?.dueDate || '').trim();
    const memberUrl = String(vars?.memberUrl || '').trim();
    const eventUrl = String(vars?.eventUrl || '').trim();
    const ticketPdfUrl = String(vars?.ticketPdfUrl || '').trim();
    const stage = String(vars?.stage || '').trim() === 'final' ? 'final' : 'nudge';
    const priceTotalRaw = Number(vars?.priceTotal ?? 0);
    const priceTotal = Number.isFinite(priceTotalRaw) ? Math.max(0, Math.round(priceTotalRaw * 100) / 100) : 0;
    const pricingLabel = String((lang === 'en' ? vars?.pricingLabelEn : vars?.pricingLabel) || vars?.pricingLabel || '').trim();
    const remainingHoursRaw = Number(vars?.remainingHours ?? 0);
    const remainingHours = Number.isFinite(remainingHoursRaw) ? Math.max(0, Math.ceil(remainingHoursRaw)) : 0;
    const attendees = Array.isArray(vars?.attendees) ? vars.attendees : [];
    const attendeeList = attendees.map((a: any) => `<li style="margin:4px 0;">${escapeHtml(a?.name || a || '')}</li>`).join('');
    const dueDateLabel = dueDate ? formatDateTimePrague(dueDate, lang) : '';
    // QR platba SPD 1.0 – vykresluje vlastní endpoint na účet spolku (payment_settings), viz lib/payments/spd.ts.
    const paymentQrUrl =
      bankAccount && priceTotal > 0
        ? `${getPublicBaseUrl()}${buildPaymentQrPath({ amount: priceTotal, vs, message: `Pupen ${eventTitle}`.slice(0, 60), format: 'png', size: 400 })}`
        : '';

    const subject =
      stage === 'final'
        ? lang === 'en'
          ? `Pupen - Final payment reminder: ${eventTitle}`
          : `Pupen - Posledni pripominka k platbe: ${eventTitle}`
        : lang === 'en'
          ? `Pupen - Payment reminder: ${eventTitle}`
          : `Pupen - Pripominka k platbe: ${eventTitle}`;

    const title =
      stage === 'final'
        ? lang === 'en'
          ? 'Reservation expires soon'
          : 'Rezervace brzy vyprsi'
        : lang === 'en'
          ? 'Complete your payment'
          : 'Dokoncete prosim platbu';

    const introHtml = `<p style="margin:0;">${
      lang === 'en'
        ? `Hello${name ? ` ${escapeHtml(name)}` : ''}, your reservation for ${escapeHtml(eventTitle)} is still awaiting payment.`
        : `Dobry den${name ? ` ${escapeHtml(name)}` : ''}, vase rezervace na akci ${escapeHtml(eventTitle)} stale ceka na uhradu.`
    }</p>`;

    const urgency =
      stage === 'final'
        ? lang === 'en'
          ? 'If the payment is not received in time, the reservation may be cancelled and the place offered to the waitlist.'
          : 'Pokud platba nedorazi vcas, rezervace muze byt zrusena a misto nabidnuto cekaci listine.'
        : lang === 'en'
          ? 'Use the payment details below to keep the reservation active.'
          : 'Pomoci platebnich udaju nize rezervaci udrzite aktivni.';

    const ctaHref = memberUrl || eventUrl;
    const ctaLabel =
      lang === 'en'
        ? memberUrl
          ? 'Open member section'
          : 'Open event detail'
        : memberUrl
          ? 'Otevrit clenskou sekci'
          : 'Otevrit detail akce';

    const secondaryLabel = lang === 'en' ? 'Download ticket PDF' : 'Stahnout PDF vstupenku';

    const html = emailDoc({
      subject,
      title,
      badge: stage === 'final' ? (lang === 'en' ? 'Final reminder' : 'Posledni pripominka') : lang === 'en' ? 'Payment reminder' : 'Pripominka platby',
      preheader:
        stage === 'final'
          ? lang === 'en'
            ? 'Your reservation will expire soon without payment.'
            : 'Bez platby rezervace brzy vyprsi.'
          : lang === 'en'
            ? 'Your reservation is still waiting for payment.'
            : 'Vase rezervace stale ceka na uhradu.',
      introHtml,
      contentHtml: `
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="${TABLE_FIXED}"><tr><td class="em-box" bgcolor="#f5f5f4" style="${BOX_STYLE}${WRAP}">
          ${attendeeList ? `<div style="font-weight:900; margin-bottom:8px;">${escapeHtml(lang === 'en' ? 'Attendees' : 'Ucastnici')}</div><ul style="padding-left:18px; margin:8px 0 0 0;">${attendeeList}</ul>` : ''}
          ${priceTotal > 0 ? `<div style="margin-top:12px; font-size:13px; color:#44403c; font-weight:900;">${escapeHtml(lang === 'en' ? 'Total price' : 'Celkova cena')}: ${escapeHtml(priceTotal.toFixed(2))} CZK${pricingLabel ? ` • ${escapeHtml(pricingLabel)}` : ''}</div>` : ''}
          ${bankAccount ? `<div style="margin-top:8px; font-size:13px; color:#44403c; font-weight:900;">${escapeHtml(lang === 'en' ? 'Account' : 'Ucet')}: ${escapeHtml(bankAccount)}</div>` : ''}
          ${vs ? `<div style="margin-top:8px; font-size:13px; color:#44403c; font-weight:900;">${escapeHtml(lang === 'en' ? 'Variable symbol' : 'Variabilni symbol')}: ${escapeHtml(vs)}</div>` : ''}
          ${dueDateLabel ? `<div style="margin-top:8px; font-size:13px; color:#44403c; font-weight:900;">${escapeHtml(lang === 'en' ? 'Pay before' : 'Uhradte do')}: ${escapeHtml(dueDateLabel)}</div>` : ''}
          ${remainingHours > 0 ? `<div style="margin-top:8px; font-size:12px; color:${stage === 'final' ? '#b91c1c' : '#57534e'}; font-weight:900;">${escapeHtml(lang === 'en' ? `Approx. ${remainingHours} hour(s) remaining.` : `Zbyva priblizne ${remainingHours} hodin.`)}</div>` : ''}
          <div style="margin-top:12px; font-size:13px; color:#57534e; font-weight:800;">${escapeHtml(urgency)}</div>
        </td></tr></table>
        ${
          paymentQrUrl
            ? `<div style="margin-top:14px; border:2px dashed ${accentColor()}; border-radius:18px; padding:16px; text-align:center;">
                <div style="font-weight:950; font-size:16px;">${escapeHtml(lang === 'en' ? 'Payment QR' : 'QR platba')}</div>
                <div style="margin-top:10px;">
                  <img src="${escapeHtml(paymentQrUrl)}" alt="QR platba / Payment QR" width="200" height="200" style="display:block;margin:0 auto;border-radius:14px;width:200px;height:200px;" />
                </div>
              </div>`
            : ''
        }
      `,
      cta: ctaHref ? { href: ctaHref, label: ctaLabel } : undefined,
      secondaryCta: ticketPdfUrl ? { href: ticketPdfUrl, label: secondaryLabel } : undefined,
      footerText:
        lang === 'en'
          ? 'This message was sent automatically by Pupen.'
          : 'Tento e-mail byl odeslan automaticky systemem Pupen.',
      toEmail: email,
      lang,
    });
    return { subject, html };
  }

  if (key === 'event_feedback_request') {
    const lang = vars?.lang === 'en' ? 'en' : 'cs';
    const email = String(vars?.email || '').trim();
    const name = String(vars?.name || email).trim();
    const eventTitle = String(vars?.eventTitle || '').trim();
    const eventDate = String(vars?.eventDate || '').trim();
    const feedbackUrl = String(vars?.feedbackUrl || '').trim();
    const eventDateLabel = eventDate ? formatDateTimePrague(eventDate, lang) : '';
    const subject = lang === 'en' ? `Pupen - How was ${eventTitle}?` : `Pupen - Jak se libila akce ${eventTitle}?`;
    const html = emailDoc({
      subject,
      title: lang === 'en' ? 'Thank you for attending' : 'Diky za ucast',
      badge: lang === 'en' ? 'Feedback' : 'Feedback',
      preheader:
        lang === 'en'
          ? 'A short survey helps us improve future events.'
          : 'Kratky dotaznik nam pomuze zlepsit dalsi akce.',
      introHtml: `<p style="margin:0;">${
        lang === 'en'
          ? `Hello${name ? ` ${escapeHtml(name)}` : ''}, thank you for joining ${escapeHtml(eventTitle)}.`
          : `Dobry den${name ? ` ${escapeHtml(name)}` : ''}, dekujeme za ucast na akci ${escapeHtml(eventTitle)}.`
      }</p>`,
      contentHtml: `
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="${TABLE_FIXED}"><tr><td class="em-box" bgcolor="#f5f5f4" style="${BOX_STYLE}${WRAP}">
          <div style="font-weight:950; font-size:16px;">${escapeHtml(eventTitle || (lang === 'en' ? 'Event' : 'Akce'))}</div>
          ${eventDateLabel ? `<div style="margin-top:8px; font-size:13px; color:#44403c; font-weight:900;">${escapeHtml(lang === 'en' ? 'Date' : 'Datum')}: ${escapeHtml(eventDateLabel)}</div>` : ''}
          <div style="margin-top:12px; font-size:13px; color:#57534e; font-weight:800;">${escapeHtml(
            lang === 'en'
              ? 'Would you spare a minute for a short satisfaction survey? Your feedback helps us improve the next events.'
              : 'Najdete si prosim minutku na kratky spokojenostni dotaznik? Vase zpetna vazba nam pomaha zlepsovat dalsi akce.',
          )}</div>
        </td></tr></table>
      `,
      cta: feedbackUrl
        ? {
            href: feedbackUrl,
            label: lang === 'en' ? 'Open survey' : 'Otevrit dotaznik',
          }
        : undefined,
      footerText:
        lang === 'en'
          ? 'This message was sent automatically by Pupen.'
          : 'Tento e-mail byl odeslan automaticky systemem Pupen.',
      toEmail: email,
      lang,
    });
    return { subject, html };
  }

  if (key === 'waitlist_offer') {
    const lang = vars?.lang === 'en' ? 'en' : 'cs';
    const email = String(vars?.email || '').trim();
    const name = String(vars?.name || email).trim();
    const eventTitle = String(vars?.eventTitle || '').trim();
    const offerUrl = String(vars?.offerUrl || '').trim();
    const offerExpiresAt = String(vars?.offerExpiresAt || '').trim();
    const pricingLabel = String((lang === 'en' ? vars?.pricingLabelEn : vars?.pricingLabel) || vars?.pricingLabel || '').trim();
    const priceTotalRaw = Number(vars?.priceTotal ?? 0);
    const priceTotal = Number.isFinite(priceTotalRaw) ? Math.max(0, Math.round(priceTotalRaw * 100) / 100) : 0;
    const attendees = Array.isArray(vars?.attendees) ? vars.attendees : [];
    const attendeeList = attendees.map((a: any) => `<li style="margin:4px 0;">${escapeHtml(a?.name || '')}</li>`).join('');

    const subject = lang === 'en' ? `Pupen — Spot available: ${eventTitle}` : `Pupen — Uvolnilo se místo: ${eventTitle}`;
    const html = emailDoc({
      subject,
      title: lang === 'en' ? 'A spot has opened up' : 'Uvolnilo se místo',
      badge: lang === 'en' ? 'Waitlist' : 'Čekací listina',
      preheader: lang === 'en' ? `Complete your registration for ${eventTitle}` : `Dokončete registraci na ${eventTitle}`,
      introHtml: `<p style="margin:0;">${
        lang === 'en'
          ? `Hello${name ? ` ${escapeHtml(name)}` : ''}, a spot has opened up for ${escapeHtml(eventTitle)}.`
          : `Dobrý den${name ? ` ${escapeHtml(name)}` : ''}, uvolnilo se místo na akci ${escapeHtml(eventTitle)}.`
      }</p>`,
      contentHtml: `
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="${TABLE_FIXED}"><tr><td class="em-box" bgcolor="#f5f5f4" style="${BOX_STYLE}${WRAP}">
          ${attendeeList ? `<div style="font-weight:900; margin-bottom:8px;">${escapeHtml(lang === 'en' ? 'Attendees' : 'Účastníci')}</div><ul style="padding-left:18px; margin:8px 0 0 0;">${attendeeList}</ul>` : ''}
          ${priceTotal > 0 ? `<div style="margin-top:12px; font-size:13px; color:#44403c; font-weight:900;">${escapeHtml(lang === 'en' ? 'Total price' : 'Celková cena')}: ${escapeHtml(priceTotal.toFixed(2))} CZK${pricingLabel ? ` • ${escapeHtml(pricingLabel)}` : ''}</div>` : ''}
          ${offerExpiresAt ? `<div style="margin-top:10px; font-size:13px; color:#44403c; font-weight:900;">${escapeHtml(lang === 'en' ? 'Offer valid until' : 'Nabídka platí do')}: ${escapeHtml(new Date(offerExpiresAt).toLocaleString(lang === 'en' ? 'en-US' : 'cs-CZ'))}</div>` : ''}
        </td></tr></table>
        <div style="margin-top:14px; font-size:13px; color:#57534e; font-weight:800;">
          ${escapeHtml(
            lang === 'en'
              ? 'Use the button below to confirm the spot and continue to payment or final confirmation.'
              : 'Pomocí tlačítka níže potvrďte místo a pokračujte k platbě nebo finálnímu potvrzení.',
          )}
        </div>
      `,
      cta: offerUrl
        ? {
            href: offerUrl,
            label: lang === 'en' ? 'Complete registration' : 'Dokončit registraci',
          }
        : undefined,
      footerText:
        lang === 'en'
          ? 'If you do not use the link in time, the spot will be offered to the next person on the waitlist.'
          : 'Pokud odkaz včas nevyužijete, místo bude nabídnuto dalšímu zájemci na čekací listině.',
      toEmail: email,
      lang,
    });
    return { subject, html };
  }

  const lang = vars?.lang === 'en' ? 'en' : 'cs';
  const email = String(vars?.email || '');
  const name = String(vars?.name || email);
  const eventTitle = String(vars?.eventTitle || '');
  const paymentMethod = String(vars?.paymentMethod || 'hotove');
  const qrToken = String(vars?.qrToken || '');
  const status = String(vars?.status || 'confirmed');
  const bankAccount = String(vars?.bankAccount || '');
  const vs = String(vars?.vs || '').trim();
  const dueDate = String(vars?.dueDate || '').trim();
  const guardianConsentUrl = String(vars?.guardianConsentUrl || '').trim();
  const guardianConsentUploadUrl = String(vars?.guardianConsentUploadUrl || '').trim();
  const ticketPdfUrl = String(vars?.ticketPdfUrl || '').trim();
  const priceTotalRaw = Number(vars?.priceTotal ?? 0);
  const priceTotal = Number.isFinite(priceTotalRaw) ? Math.max(0, Math.round(priceTotalRaw * 100) / 100) : 0;
  const pricingLabel = String((lang === 'en' ? vars?.pricingLabelEn : vars?.pricingLabel) || vars?.pricingLabel || '').trim();

  const isWaitlist = status === 'waitlist';
  const isPrevod = paymentMethod === 'prevod';

  const statusLabel =
    lang === 'en'
      ? status === 'confirmed'
        ? 'Confirmed'
        : status === 'reserved'
          ? 'Reserved'
          : status === 'waitlist'
            ? 'Waitlist'
            : status === 'cancelled'
              ? 'Cancelled'
              : status
      : status === 'confirmed'
        ? 'Potvrzeno'
        : status === 'reserved'
          ? 'Rezervováno'
          : status === 'waitlist'
            ? 'Čekací listina'
            : status === 'cancelled'
              ? 'Zrušeno'
              : status;

  const subject =
    lang === 'en'
      ? isWaitlist
        ? `Pupen — Waitlist: ${eventTitle}`
        : `Pupen — Ticket: ${eventTitle}`
      : isWaitlist
        ? `Pupen — Čekací listina: ${eventTitle}`
        : `Pupen — Vstupenka: ${eventTitle}`;
  const attendees = Array.isArray(vars?.attendees) ? vars.attendees : [];

  const attendeeList = attendees
    .map((a: any) => `<li style="margin: 4px 0;">${escapeHtml(a?.name || '')}</li>`)
    .join('');

  const baseUrl = getPublicBaseUrl();
  // QR nese podepsaný token (HMAC, doplní lib/email/render.ts); starší volání bez podpisu fungují dál.
  const qrSigned = String(vars?.qrSigned || '').trim() || qrToken;
  const validateUrl = `${baseUrl}/${lang}/admin/tickets/validate?token=${encodeURIComponent(qrSigned)}`;
  const walletAppleUrl = String(vars?.walletAppleUrl || '').trim();
  const walletGoogleUrl = String(vars?.walletGoogleUrl || '').trim();
  const manageUrl = String(vars?.manageUrl || '').trim();
  const manageBlock = manageUrl
    ? `<div style="margin-top:10px; font-size:12px; font-weight:900;"><a href="${escapeHtml(manageUrl)}" style="color:${accentColor()}; text-decoration:none;">${escapeHtml(
        lang === 'en' ? 'Manage registration (cancel / transfer ticket)' : 'Spravovat registraci (storno / předání vstupenky)',
      )}</a></div>`
    : '';
  const walletBlock =
    !isWaitlist && (walletAppleUrl || walletGoogleUrl)
      ? `<div style="margin-top:12px;">${[
          walletAppleUrl
            ? `<a href="${escapeHtml(walletAppleUrl)}" style="display:inline-block;margin:4px 6px 4px 0;padding:9px 14px;border-radius:12px;background:#111827;color:#ffffff;font-weight:900;font-size:13px;text-decoration:none;">${escapeHtml(lang === 'en' ? 'Add to Apple Wallet' : 'Přidat do Apple Wallet')}</a>`
            : '',
          walletGoogleUrl
            ? `<a href="${escapeHtml(walletGoogleUrl)}" style="display:inline-block;margin:4px 6px 4px 0;padding:9px 14px;border-radius:12px;background:#1f2937;color:#ffffff;font-weight:900;font-size:13px;text-decoration:none;">${escapeHtml(lang === 'en' ? 'Add to Google Wallet' : 'Přidat do Google Wallet')}</a>`
            : '',
        ].join('')}</div>`
      : '';
  const qrPayload = validateUrl;
  const qrImgUrl = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(qrPayload)}`;

  const html = emailDoc({
    subject,
    title: eventTitle || 'Vstupenka',
    badge: isWaitlist ? (lang === 'en' ? 'Waitlist' : 'Čekací listina') : lang === 'en' ? 'Ticket' : 'Vstupenka',
    preheader: isWaitlist
      ? lang === 'en'
        ? `Waitlist: ${eventTitle}`
        : `Čekací listina: ${eventTitle}`
      : lang === 'en'
        ? `Ticket: ${eventTitle}`
        : `Vstupenka: ${eventTitle}`,
    introHtml: `<p style="margin:0;">${escapeHtml(name)}</p>`,
    contentHtml: `
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="${TABLE_FIXED}"><tr><td class="em-box" bgcolor="#f5f5f4" style="${BOX_STYLE}${WRAP}">
        <div style="font-weight:900;">${escapeHtml(lang === 'en' ? 'Status' : 'Stav')}: ${escapeHtml(statusLabel)}</div>
        ${
          attendeeList
            ? `<div style="margin-top:12px; font-weight:900;">${escapeHtml(lang === 'en' ? 'Attendees' : 'Účastníci')}:</div><ul style="padding-left:18px; margin:8px 0 0 0;">${attendeeList}</ul>`
            : ''
        }
        ${
          priceTotal > 0
            ? `<div style="margin-top:12px; font-size:13px; color:#44403c; font-weight:900;">${escapeHtml(
                lang === 'en' ? 'Total price' : 'Celková cena',
              )}: ${escapeHtml(priceTotal.toFixed(2))} CZK${pricingLabel ? ` • ${escapeHtml(pricingLabel)}` : ''}</div>`
            : ''
        }
        ${vs ? `<div style="margin-top:8px; font-size:13px; color:#44403c; font-weight:900;">${escapeHtml(lang === 'en' ? 'Variable symbol' : 'Variabilní symbol')}: ${escapeHtml(vs)}</div>` : ''}
        <hr style="border:none; border-top:1px solid #e7e5e4; margin:14px 0;" />
        <div style="font-weight:900; margin-bottom:8px;">${escapeHtml(lang === 'en' ? 'QR code / token' : 'QR kód / token')}</div>
        <div class="em-secret" style="display:inline-block; background:#ffffff; border:1px solid #e7e5e4; border-radius:14px; padding:10px 12px; font-weight:950; letter-spacing:0.22em; font-size:18px;">${escapeHtml(
          qrToken,
        )}</div>
        <div style="margin-top:12px;">
          <img src="${qrImgUrl}" alt="Ticket QR" width="220" height="220" style="margin:0; border-radius:14px; border:1px solid #e7e5e4; background:#ffffff; padding:10px;" />
        </div>
        <div style="margin-top:10px; font-size:12px; color:#78716c; font-weight:800;">${escapeHtml(
          lang === 'en' ? 'Show the QR code (or token) at the entrance.' : 'Při vstupu ukažte QR kód (nebo token).',
        )}</div>
        <div style="margin-top:6px; font-size:12px; color:${accentColor()}; font-weight:900;">
          <a href="${escapeHtml(validateUrl)}" style="color:${accentColor()}; text-decoration:none;">${escapeHtml(
            lang === 'en' ? 'Open organizer validation page' : 'Otevřít validační stránku pořadatele',
          )}</a>
        </div>
        ${walletBlock}
        ${manageBlock}
      </td></tr></table>
      ${
        isPrevod && !isWaitlist
          ? `<div style="margin-top:14px; border:2px dashed ${accentColor()}; border-radius:18px; padding:16px; text-align:center;">
              <div style="font-weight:950; font-size:16px;">${escapeHtml(lang === 'en' ? 'Payment details' : 'Platební údaje')}</div>
              <div style="margin-top:8px; font-weight:800;">${escapeHtml(
                lang === 'en' ? 'Please pay within 24 hours, otherwise the reservation will be cancelled.' : 'Prosíme o úhradu do 24 hodin, jinak bude rezervace zrušena.',
              )}</div>
              <div style="margin-top:10px; font-size:12px; color:#78716c; font-weight:900;">${escapeHtml(
                lang === 'en' ? 'Account' : 'Účet',
              )}: ${escapeHtml(bankAccount || '—')}</div>
              ${
                priceTotal > 0
                  ? `<div style="margin-top:6px; font-size:12px; color:#78716c; font-weight:900;">${escapeHtml(
                      lang === 'en' ? 'Amount' : 'Částka',
                    )}: ${escapeHtml(priceTotal.toFixed(2))} CZK</div>`
                  : ''
              }
              ${vs ? `<div style="margin-top:6px; font-size:12px; color:#78716c; font-weight:900;">${escapeHtml(lang === 'en' ? 'Variable symbol' : 'Variabilní symbol')}: ${escapeHtml(vs)}</div>` : ''}
              ${dueDate ? `<div style="margin-top:6px; font-size:12px; color:#78716c; font-weight:900;">${escapeHtml(lang === 'en' ? 'Pay before' : 'Uhraďte do')}: ${escapeHtml(new Date(dueDate).toLocaleString(lang === 'en' ? 'en-US' : 'cs-CZ'))}</div>` : '' }
              <div style="margin-top:10px;">
                <img src="${escapeHtml(`${baseUrl}${buildPaymentQrPath({ amount: priceTotal > 0 ? priceTotal : null, vs, message: `Pupen ${eventTitle}`.slice(0, 60), format: 'png', size: 400 })}`)}" alt="QR platba" width="200" height="200" style="display:block;margin:0 auto;border-radius:14px;width:200px;height:200px;" />
              </div>
            </div>`
          : ''
      }
      ${
        guardianConsentUrl
          ? `<div style="margin-top:14px; border:1px solid #fde68a; background:#fffbeb; border-radius:18px; padding:16px;">
              <div style="font-weight:950; font-size:16px; color:#92400e;">${escapeHtml(lang === 'en' ? 'Guardian consent required' : 'Vyžadován souhlas zákonného zástupce')}</div>
              <div style="margin-top:8px; font-size:13px; color:#78350f; font-weight:800;">${escapeHtml(
                lang === 'en'
                  ? 'At least one participant is under 18. Download the pre-filled PDF, have it signed by a legal guardian and upload it back before the event.'
                  : 'Alespoň jeden účastník je mladší 18 let. Stáhněte si předvyplněné PDF, nechte ho podepsat zákonným zástupcem a nahrajte ho zpět před akcí.',
              )}</div>
              <div style="margin-top:12px;">
                <a href="${escapeHtml(guardianConsentUrl)}" style="color:${accentColor()}; font-weight:900; text-decoration:none;">${escapeHtml(
                  lang === 'en' ? 'Download consent PDF' : 'Stáhnout PDF souhlasu',
                )}</a>
              </div>
              ${
                guardianConsentUploadUrl
                  ? `<div style="margin-top:8px;">
                      <a href="${escapeHtml(guardianConsentUploadUrl)}" style="color:${accentColor()}; font-weight:900; text-decoration:none;">${escapeHtml(
                        lang === 'en' ? 'Upload signed consent' : 'Nahrát podepsaný souhlas',
                      )}</a>
                    </div>`
                  : ''
              }
            </div>`
          : ''
      }
      ${
        ticketPdfUrl
          ? `<div style="margin-top:14px; border:1px solid ${accentBorder()}; background:${accentSoft()}; border-radius:18px; padding:16px;">
              <div style="font-weight:950; font-size:16px; color:${accentInk()};">${escapeHtml(lang === 'en' ? 'Printable ticket PDF' : 'Tisknutelna PDF vstupenka')}</div>
              <div style="margin-top:8px; font-size:13px; color:${accentInk()}; font-weight:800;">${escapeHtml(
                lang === 'en'
                  ? 'A printable PDF ticket is attached to this email. You can also download it again using the link below.'
                  : 'Tisknutelna PDF vstupenka je prilozena k tomuto e-mailu. Znovu si ji muzete stahnout i pres odkaz nize.',
              )}</div>
              <div style="margin-top:12px;">
                <a href="${escapeHtml(ticketPdfUrl)}" style="color:${accentColor()}; font-weight:900; text-decoration:none;">${escapeHtml(
                  lang === 'en' ? 'Download ticket PDF' : 'Stahnout PDF vstupenku',
                )}</a>
              </div>
            </div>`
          : ''
      }
    `,
    footerText: 'Tento e‑mail byl odeslán automaticky systémem Pupen.',
    lang,
  });

  return { subject, html };
}

export function getEmailTemplateDefaultSource(key: EmailTemplateKey) {
  const placeholder: any = {
    lang: 'cs',
    toEmail: '{{toEmail}}',
    email: '{{email}}',
    firstName: '{{firstName}}',
    lastName: '{{lastName}}',
    password: '{{password}}',
    resetUrl: '{{resetUrl}}',
    verifyUrl: '{{verifyUrl}}',
    threadUrl: '{{threadUrl}}',
    followupCode: '{{followupCode}}',
    code: '{{code}}',
    subject: '{{subject}}',
    html: '{{{html}}}',
    preheader: '{{preheader}}',
    unsubLink: '{{unsubLink}}',
    preferencesLink: '{{preferencesLink}}',
    actionUrl: '{{actionUrl}}',
    adminName: '{{adminName}}',
    message: '{{message}}',
    reason: '{{reason}}',
  };
  return renderEmailTemplate(key, placeholder);
}

/* --- Sdílené stavební bloky pro systémové e-maily mimo registr šablon (např. záloha logů) --- */
export type SystemEmailLayoutOptions = Parameters<typeof emailDoc>[0];
export const renderSystemEmailLayout = (opts: SystemEmailLayoutOptions) => emailDoc(opts);
export const emailKeyValueRows = (rows: Array<[string, unknown]>) => rows.map(([k, v]) => section(k, v)).join('');
export const emailInfoBox = (innerHtml: string, tone?: EmailTone) => box(innerHtml, tone ? { tone } : undefined);
export const emailEscapeHtml = (value: unknown) => escapeHtml(value);
export const emailSpacer = (px = 12) => spacer(px);
