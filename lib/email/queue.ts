import { getServerSupabase } from '@/lib/supabase-server';
import type { Attachment } from 'nodemailer/lib/mailer';
import { MAIL_KIND_HEADER, resolveCategorizedFrom } from '@/lib/email/mailer';
import { isUrgentEmailKind, scheduleEmailQueueKick } from '@/lib/email/queue-kick';
import { ensurePlainText } from '@/lib/email/plain-text';

interface QueueIdRow {
  id?: string | number | null;
}

interface QueueInsertRow {
  status: 'queued' | 'retry';
  to_email: string;
  from_email: string;
  reply_to: string | null;
  subject: string;
  html: string;
  meta: EmailQueueMeta;
  last_error: string | null;
  max_attempts: number;
  attempt_count: number;
  next_attempt_at: string;
  updated_at: string;
  text?: string | null;
  headers?: Record<string, string>;
}

interface NormalizedQueueError {
  message: string;
  name: string;
  code: string;
  command: string;
  responseCode: number | null;
  response: string;
  stack: string;
}

interface QueueTransportMessage {
  from: string;
  to: string;
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
  headers?: Record<string, string>;
  attachments?: Attachment[];
}

interface QueueTransporter {
  sendMail(message: QueueTransportMessage, ...args: unknown[]): Promise<unknown> | void;
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error || '');
}

function isSchemaCacheMissingTable(error: unknown) {
  const msg = errorMessage(error);
  return msg.includes('Could not find the table') && msg.includes('in the schema cache');
}

function isSchemaCacheMissingColumn(error: unknown) {
  const msg = errorMessage(error);
  return msg.includes('in the schema cache') && msg.toLowerCase().includes('column');
}

function toRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function normalizeError(error: unknown): NormalizedQueueError {
  const err = toRecord(error);
  return {
    message: String(err.message || error || ''),
    name: err.name ? String(err.name) : '',
    code: err.code ? String(err.code) : '',
    command: err.command ? String(err.command) : '',
    responseCode: typeof err.responseCode === 'number' ? err.responseCode : null,
    response: err.response ? String(err.response) : '',
    stack: err.stack ? String(err.stack) : '',
  };
}

/** Chyba „SMTP není nastavené“ z `getMailer()` (prázdné email_settings i SMTP_* v env). */
export function isEmailNotConfiguredError(error: unknown) {
  const msg = errorMessage(error);
  return msg === 'Email not configured' || msg.startsWith('Invalid SMTP port');
}

export const EMAIL_NOT_CONFIGURED_REASON =
  'SMTP není nakonfigurováno (Pupen Control → E-mail → SMTP, nebo SMTP_HOST/SMTP_USER/SMTP_PASS v env). E-mail čeká ve frontě a odešle se po nastavení SMTP tlačítkem „Zpracovat frontu“ nebo cronem. / SMTP is not configured; the e-mail is waiting in the queue.';

/** Čitelný důvod pro `email_send_queue.last_error`. */
export function describeEmailError(error: unknown) {
  if (isEmailNotConfiguredError(error)) {
    const msg = errorMessage(error);
    return msg === 'Email not configured' ? EMAIL_NOT_CONFIGURED_REASON : `${msg} – e-mail čeká ve frontě.`;
  }
  const info = normalizeError(error);
  const parts = [info.message || 'Odeslání selhalo', info.code ? `code=${info.code}` : '', info.responseCode ? `smtp=${info.responseCode}` : '']
    .filter(Boolean)
    .join(' · ');
  return `Přímé odeslání přes SMTP selhalo: ${parts}. E-mail byl zařazen do fronty k opakování.`.slice(0, 2000);
}

/**
 * Bez SMTP nelze frontu zpracovat: čekajícím e-mailům jen doplníme čitelný důvod do `last_error`
 * (bez navýšení attempt_count), aby bylo v záložce „E-mail fronta“ vidět, proč neodcházejí.
 */
export async function annotatePendingQueueWithError(reason: string, supabase?: ReturnType<typeof getServerSupabase>) {
  try {
    const sb = supabase || getServerSupabase();
    const res = await sb
      .from('email_send_queue')
      .update({ last_error: reason, updated_at: new Date().toISOString() })
      .in('status', ['queued', 'retry'])
      .select('id');
    return res.error ? 0 : (res.data || []).length;
  } catch {
    return 0;
  }
}

export type EmailQueueMeta = {
  kind?: string;
  template_key?: string;
  source?: string;
  [k: string]: unknown;
};

export type EnqueueEmailInput = {
  to: string;
  from: string;
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
  headers?: Record<string, string>;
  meta?: EmailQueueMeta;
  maxAttempts?: number;
  lastError?: string;
  status?: 'queued' | 'retry';
};

export async function enqueueEmailSend(input: EnqueueEmailInput, supabase?: ReturnType<typeof getServerSupabase>) {
  try {
    const sb = supabase || getServerSupabase();
    const from = await resolveCategorizedFrom(input.from, input.meta).catch(() => input.from);
    const base: QueueInsertRow = {
      status: input.status === 'retry' ? 'retry' : 'queued',
      to_email: input.to,
      from_email: from,
      reply_to: input.replyTo || null,
      subject: input.subject,
      html: input.html,
      meta: input.meta || {},
      last_error: input.lastError || null,
      max_attempts: typeof input.maxAttempts === 'number' ? input.maxAttempts : 5,
      attempt_count: 0,
      next_attempt_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    let res = await sb
      .from('email_send_queue')
      .insert([{ ...base, text: ensurePlainText(input.text, input.html) || null, headers: input.headers || {} }])
      .select('id')
      .single<QueueIdRow>();
    if (res.error && isSchemaCacheMissingColumn(res.error)) {
      res = await sb.from('email_send_queue').insert([base]).select('id').single<QueueIdRow>();
    }
    if (res.error) throw res.error;
    // Hesla, reset, bezpečnostní notifikace, přístupy/pozvánky → odeslat hned (neblokující, debounced).
    if (isUrgentEmailKind(input.meta?.kind)) scheduleEmailQueueKick();
    return { ok: true as const, queueId: res.data?.id ? String(res.data.id) : null };
  } catch (error: unknown) {
    if (isSchemaCacheMissingTable(error)) return { ok: false as const, skipped: 'missing_table' as const };
    return { ok: false as const, error };
  }
}

/** Přidá interní hlavičku s druhem e-mailu (pro rozhodnutí o List-Unsubscribe v mailer pluginu; před odesláním se odstraní). */
export function withMailKindHeader(headers: Record<string, string> | null | undefined, kind: unknown) {
  const k = String(kind || '').trim();
  const base = headers && typeof headers === 'object' ? headers : {};
  return k ? { ...base, [MAIL_KIND_HEADER]: k } : headers || undefined;
}

export async function sendMailWithQueueFallback(opts: {
  transporter: QueueTransporter;
  message: QueueTransportMessage;
  meta?: EmailQueueMeta;
  supabase?: ReturnType<typeof getServerSupabase>;
}) {
  const from = await resolveCategorizedFrom(opts.message.from, opts.meta).catch(() => opts.message.from);
  try {
    await opts.transporter.sendMail({
      from,
      to: opts.message.to,
      subject: opts.message.subject,
      html: opts.message.html,
      text: ensurePlainText(opts.message.text, opts.message.html) || undefined,
      replyTo: opts.message.replyTo || undefined,
      headers: withMailKindHeader(opts.message.headers, opts.meta?.kind),
      attachments: opts.message.attachments,
    });
    return { ok: true as const };
  } catch (error: unknown) {
    const info = normalizeError(error);
    const lastError = describeEmailError(error);
    const notConfigured = isEmailNotConfiguredError(error);
    const enq = await enqueueEmailSend(
      {
        to: opts.message.to,
        from,
        replyTo: opts.message.replyTo,
        subject: opts.message.subject,
        html: opts.message.html,
        text: opts.message.text,
        headers: opts.message.headers,
        meta: { ...(opts.meta || {}), last_error: lastError, enqueue_error: info, smtp_configured: !notConfigured },
        lastError,
        // Nenakonfigurované SMTP → čeká (queued); selhání živého SMTP → retry (opakované doručení).
        status: notConfigured ? 'queued' : 'retry',
      },
      opts.supabase,
    );
    return {
      ok: false as const,
      queued: enq.ok === true,
      queueId: enq.ok ? enq.queueId : null,
      notConfigured,
      lastError,
      error,
      enqueue: enq,
    };
  }
}
