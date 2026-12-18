import { resolveMx } from 'node:dns/promises';
import nodemailer from 'nodemailer';
import { logMail } from '@/lib/admin-tools-server';
import { queueMail } from '@/lib/mail-outbox';
import { getPublicHost } from '@/lib/public-base-url';

/**
 * Minimální SMTP odesílání pro systémové e-maily (export audit logu, žádost o přidání IP).
 * Konfigurace: SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, EMAIL_FROM (viz .env.example).
 *
 * Bez SMTP_HOST může volající povolit `allowDirect`: zpráva se předá přímo poštovnímu serveru
 * příjemce (MX, port 25, bez přihlášení), u pupen.org tedy Mailcow.
 */
export function isMailerConfigured(): boolean {
  if (process.env.MAIL_SINK_HOST) return true;
  return !!process.env.SMTP_HOST && !!(process.env.EMAIL_FROM || process.env.SMTP_USER);
}

export function mailMode(): 'smtp' | 'direct' | 'none' {
  if (isMailerConfigured()) return 'smtp';
  return !process.env.SMTP_HOST && process.env.EMAIL_FROM ? 'direct' : 'none';
}

type MailOptions = {
  to: string[];
  subject: string;
  text: string;
  html?: string;
  /** Jiný odesílatel než EMAIL_FROM. Když ho server odmítne, zpráva odejde z EMAIL_FROM. */
  from?: { name: string; address: string };
  /** Povolí doručení bez SMTP účtu; jen pro jednoho příjemce. */
  allowDirect?: boolean;
  attachments?: { filename: string; content: string | Buffer; contentType: string }[];
  /** Adresa pro odpověď (např. odesílatel kontaktního formuláře). */
  replyTo?: string;
  /** Další hlavičky (List-Unsubscribe u newsletteru). */
  headers?: Record<string, string>;
  /** Při selhání uložit do fronty k opakování (AUT-049). Nepoužívat pro jednorázové kódy. */
  retry?: boolean;
};

async function createTransport(options: MailOptions) {
  const timeouts = { connectionTimeout: 10_000, socketTimeout: 20_000 };
  const tls = { rejectUnauthorized: process.env.SMTP_TLS_REJECT_UNAUTHORIZED !== 'false' };

  // Sandbox (SEC-033): všechny e-maily končí v lokálním náhledu (Mailpit), nikdy u skutečných příjemců.
  if (process.env.MAIL_SINK_HOST) return nodemailer.createTransport({ ...timeouts, host: process.env.MAIL_SINK_HOST, port: Number(process.env.MAIL_SINK_PORT) || 1025, secure: false, ignoreTLS: true });

  if (isMailerConfigured()) {
    const port = Number(process.env.SMTP_PORT) || 465;
    return nodemailer.createTransport({
      ...timeouts,
      host: process.env.SMTP_HOST,
      port,
      secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || '' } : undefined,
      tls,
    });
  }

  if (!options.allowDirect || mailMode() !== 'direct' || options.to.length !== 1) throw new Error('SMTP není nakonfigurované');
  const records = await resolveMx(options.to[0].split('@')[1]);
  const [mx] = records.sort((a, b) => a.priority - b.priority);
  if (!mx) throw new Error('Doména příjemce nemá MX záznam');
  return nodemailer.createTransport({ ...timeouts, host: mx.exchange, port: 25, secure: false, name: process.env.SMTP_EHLO_NAME || getPublicHost(), tls });
}

/** Odmítnutí obálky (typicky adresa odesílatele, která účtu nepatří nebo neexistuje). */
function isRejectedEnvelope(error: unknown) {
  const { code, responseCode } = (error ?? {}) as { code?: string; responseCode?: number };
  return code === 'EENVELOPE' || responseCode === 550 || responseCode === 553;
}

export async function sendMail(options: MailOptions) {
  try {
    await deliver(options);
    await logMail(options.to, options.subject);
  } catch (error) {
    await logMail(options.to, options.subject, error);
    if (!options.retry) throw error;
    // Zařazeno do fronty = volající může pokračovat; jinak chyba jde dál.
    if (!(await queueMail(options, error))) throw error;
  }
}

/**
 * Sandbox bez lokálního sinku (MAIL_SINK_HOST): s MAIL_SANDBOX_REDIRECT jdou všechny e-maily jen na tuto adresu
 * (původní příjemci se připíšou do předmětu), takže se skutečným lidem z testovacího prostředí nic nedoručí.
 */
function sandboxRedirect(options: MailOptions): MailOptions {
  const target = (process.env.MAIL_SANDBOX_REDIRECT || '').trim();
  if (!target || process.env.MAIL_SINK_HOST) return options;
  return { ...options, to: [target], cc: undefined, bcc: undefined, subject: `[sandbox → ${options.to.join(', ').slice(0, 80)}] ${options.subject}`.slice(0, 200) } as MailOptions;
}

async function deliver(rawOptions: MailOptions) {
  const options = sandboxRedirect(rawOptions);
  const transport = await createTransport(options);
  const fallbackFrom = process.env.EMAIL_FROM || process.env.SMTP_USER;
  const message = {
    to: options.to.join(', '),
    subject: options.subject,
    text: options.text,
    html: options.html,
    attachments: options.attachments,
    headers: options.headers,
    replyTo: options.replyTo,
  };
  try {
    await transport.sendMail({ ...message, from: options.from ?? fallbackFrom });
  } catch (error) {
    if (!options.from || !fallbackFrom || !isRejectedEnvelope(error)) throw error;
    console.warn('[mailer] Odesílatel byl odmítnut, posílá se z EMAIL_FROM.');
    await transport.sendMail({ ...message, from: fallbackFrom });
  }
}
