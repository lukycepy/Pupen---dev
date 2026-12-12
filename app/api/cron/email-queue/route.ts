import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabase-server';
import { getMailerWithSettings, resolveCategorizedFrom } from '@/lib/email/mailer';
import { annotatePendingQueueWithError, describeEmailError, isEmailNotConfiguredError, withMailKindHeader } from '@/lib/email/queue';
import { requireCronRequest } from '@/lib/cron-auth';
import { syncReadOnlyScheduleAudit } from '@/lib/security/read-only';
import { writeServerLog } from '@/lib/logs/server-logger';

export const runtime = 'nodejs';

interface EmailQueueJobRow {
  id?: string | number | null;
  to_email?: string | null;
  from_email?: string | null;
  reply_to?: string | null;
  subject?: string | null;
  html?: string | null;
  text?: string | null;
  headers?: Record<string, string> | null;
  meta?: Record<string, unknown> | null;
  attempt_count?: number | string | null;
  max_attempts?: number | string | null;
}

interface NormalizedEmailQueueError {
  message: string;
  name: string;
  code: string;
  command: string;
  responseCode: number | null;
  response: string;
  stack: string;
}

type VerifiableTransporter = Awaited<ReturnType<typeof getMailerWithSettings>> & {
  verify?: () => Promise<unknown>;
};

function backoffSeconds(attempt: number) {
  if (attempt <= 1) return 60;
  if (attempt === 2) return 5 * 60;
  if (attempt === 3) return 30 * 60;
  if (attempt === 4) return 2 * 60 * 60;
  return 12 * 60 * 60;
}

function toRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function normalizeError(error: unknown): NormalizedEmailQueueError {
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

function isPermanentSmtpError(info: ReturnType<typeof normalizeError>) {
  if (info.code === 'EAUTH') return true;
  if (info.responseCode === 535) return true;
  const m = info.message.toLowerCase();
  if (m.includes('auth') && m.includes('fail')) return true;
  if (m.includes('invalid') && m.includes('login')) return true;
  if (m.includes('invalid smtp port')) return true;
  return false;
}

function getHeaders(value: unknown) {
  return value && typeof value === 'object' ? (value as Record<string, string>) : undefined;
}

function getMeta(value: unknown) {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function hasVerify(transporter: VerifiableTransporter): transporter is VerifiableTransporter & { verify: () => Promise<unknown> } {
  return typeof transporter.verify === 'function';
}

export async function GET(req: Request) {
  if (!(await requireCronRequest(req))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  // Heartbeat (cron každou minutu): systémový audit naplánovaného zapnutí/vypnutí Read-Only režimu.
  // Nezávislé na frontě – chyba syncu nesmí zastavit odesílání.
  const readOnlyAudit = await syncReadOnlyScheduleAudit().catch(() => null);
  if (readOnlyAudit?.changed) {
    await writeServerLog({
      level: 'warn',
      category: 'security',
      message: `Read-only mode ${readOnlyAudit.active ? 'auto-enabled' : 'auto-disabled'} (schedule)`,
      data: { action: readOnlyAudit.action, source: 'cron' },
      req,
    }).catch(() => {});
  }

  const url = new URL(req.url);
  const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || 25)));
  const workerId = `cron:${Math.random().toString(36).slice(2)}:${Date.now().toString(36)}`;
  const supabase = getServerSupabase();

  try {
    let transporter: VerifiableTransporter;
    try {
      transporter = await getMailerWithSettings() as VerifiableTransporter;
    } catch (error: unknown) {
      if (!isEmailNotConfiguredError(error)) throw error;
      const reason = describeEmailError(error);
      const pending = await annotatePendingQueueWithError(reason, supabase);
      return NextResponse.json({ ok: false, code: 'EMAIL_NOT_CONFIGURED', error: reason, processed: 0, pending });
    }

    const claim = await supabase.rpc('email_queue_claim', { max_rows: limit, worker_id: workerId });
    if (claim.error) throw claim.error;
    const jobs: EmailQueueJobRow[] = Array.isArray(claim.data) ? claim.data : [];
    if (!jobs.length) return NextResponse.json({ ok: true, processed: 0 });

    try {
      if (hasVerify(transporter)) {
        await transporter.verify();
      }
    } catch (error: unknown) {
      const info = normalizeError(error);
      const errMsg = info.message;
      let retried = 0;
      let dead = 0;

      for (const j of jobs) {
        const id = String(j.id || '');
        const to = String(j.to_email || '');
        const from = String(j.from_email || '');
        const replyTo = j.reply_to ? String(j.reply_to) : '';
        const subject = String(j.subject || '');
        const html = String(j.html || '');
        const text = j.text ? String(j.text) : '';
        const headers = getHeaders(j.headers);
        const attemptCount = Number(j.attempt_count || 0);
        const maxAttempts = Number(j.max_attempts || 5);
        const nextAttempt = attemptCount + 1;
        const meta = getMeta(j.meta);
        const meta2 = { ...meta, last_error: info };

        if (isPermanentSmtpError(info) || nextAttempt >= maxAttempts) {
          try {
            await supabase.from('email_send_dead_letters').insert([
              {
                queue_id: id,
                to_email: to,
                from_email: from,
                reply_to: replyTo || null,
                subject,
                html,
                text: text || null,
                headers: headers || {},
                meta: meta2,
                attempt_count: nextAttempt,
                max_attempts: maxAttempts,
                final_error: errMsg,
                failed_at: new Date().toISOString(),
              },
            ]);
          } catch {}
          try {
            await supabase.from('email_audit_logs').insert([
              {
                queue_id: id,
                to_email: to,
                from_email: from,
                subject,
                status: 'failed',
                meta: meta2,
                error: info,
              },
            ]);
          } catch {}
          await supabase.from('email_send_queue').delete().eq('id', id);
          dead += 1;
          continue;
        }

        const nextAt = new Date(Date.now() + backoffSeconds(nextAttempt) * 1000).toISOString();
        await supabase
          .from('email_send_queue')
          .update({
            status: 'retry',
            attempt_count: nextAttempt,
            last_error: errMsg,
            meta: meta2,
            next_attempt_at: nextAt,
            locked_at: null,
            locked_by: null,
            updated_at: new Date().toISOString(),
          })
          .eq('id', id);
        try {
          await supabase.from('email_audit_logs').insert([
            {
              queue_id: id,
              to_email: to,
              from_email: from,
              subject,
              status: 'retry',
              meta: meta2,
              error: info,
            },
          ]);
        } catch {}
        retried += 1;
      }

      return NextResponse.json({ ok: false, processed: jobs.length, okCount: 0, retried, dead, error: errMsg });
    }

    let ok = 0;
    let retried = 0;
    let dead = 0;

    for (const j of jobs) {
      const id = String(j.id || '');
      const to = String(j.to_email || '');
      // Dynamické jméno odesílatele podle meta.kind (i pro e-maily zařazené před zavedením kategorií).
      const from = await resolveCategorizedFrom(String(j.from_email || ''), getMeta(j.meta)).catch(() => String(j.from_email || ''));
      const replyTo = j.reply_to ? String(j.reply_to) : '';
      const subject = String(j.subject || '');
      const html = String(j.html || '');
      const text = j.text ? String(j.text) : '';
      const headers = withMailKindHeader(getHeaders(j.headers), getMeta(j.meta)?.kind);
      const attemptCount = Number(j.attempt_count || 0);
      const maxAttempts = Number(j.max_attempts || 5);

      try {
        await transporter.sendMail({
          from,
          to,
          subject,
          html,
          text: text || undefined,
          replyTo: replyTo || undefined,
          headers,
        });
        try {
          await supabase.from('email_audit_logs').insert([
            {
              queue_id: id,
              to_email: to,
              from_email: from,
              subject,
              status: 'sent',
              meta: getMeta(j.meta),
            },
          ]);
        } catch {}
        const del = await supabase.from('email_send_queue').delete().eq('id', id);
        if (del.error) throw del.error;
        ok += 1;
      } catch (error: unknown) {
        const nextAttempt = attemptCount + 1;
        const info = normalizeError(error);
        const errMsg = info.message;
        const meta = getMeta(j.meta);
        const meta2 = { ...meta, last_error: info };

        if (isPermanentSmtpError(info) || nextAttempt >= maxAttempts) {
          try {
            await supabase.from('email_send_dead_letters').insert([
              {
                queue_id: id,
                to_email: to,
                from_email: from,
                reply_to: replyTo || null,
                subject,
                html,
                text: text || null,
                headers: headers || {},
                meta: meta2,
                attempt_count: nextAttempt,
                max_attempts: maxAttempts,
                final_error: errMsg,
                failed_at: new Date().toISOString(),
              },
            ]);
          } catch {}
          try {
            await supabase.from('email_audit_logs').insert([
              {
                queue_id: id,
                to_email: to,
                from_email: from,
                subject,
                status: 'failed',
                meta: meta2,
                error: info,
              },
            ]);
          } catch {}
          await supabase.from('email_send_queue').delete().eq('id', id);
          dead += 1;
          continue;
        }

        const nextAt = new Date(Date.now() + backoffSeconds(nextAttempt) * 1000).toISOString();
        await supabase
          .from('email_send_queue')
          .update({
            status: 'retry',
            attempt_count: nextAttempt,
            last_error: errMsg,
            meta: meta2,
            next_attempt_at: nextAt,
            locked_at: null,
            locked_by: null,
            updated_at: new Date().toISOString(),
          })
          .eq('id', id);
        try {
          await supabase.from('email_audit_logs').insert([
            {
              queue_id: id,
              to_email: to,
              from_email: from,
              subject,
              status: 'retry',
              meta: meta2,
              error: info,
            },
          ]);
        } catch {}
        retried += 1;
      }
    }

    return NextResponse.json({ ok: true, processed: jobs.length, okCount: ok, retried, dead });
  } catch (error: unknown) {
    console.error('[cron:email-queue]', error instanceof Error ? error.message : 'Error');
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}
