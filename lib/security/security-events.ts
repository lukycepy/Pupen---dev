import { getClientIp } from '@/lib/client-ip';
import { enqueueEmailTrigger } from '@/lib/email/triggers';
import { sanitizeLogValue } from '@/lib/logs/sanitize';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { getServerSupabase } from '@/lib/supabase-server';

/**
 * Bezpečnostní události účtu: zápis do `user_security_logs` (+ IP a user-agent)
 * a česko-anglická notifikace do `email_send_queue` (trigger `security_notification`).
 *
 * Nikdy nevyhazuje výjimku: chybějící SMTP / tabulka / šablona nesmí zablokovat uživatele.
 * E-mail se jen zařadí do fronty; samotné odeslání řeší cron `/api/cron/email-queue`.
 */

export type SecurityNotifyEvent =
  | 'PASSWORD_CHANGED'
  | 'PASSWORD_RESET_BY_ADMIN'
  | 'PASSKEY_REGISTERED'
  | 'PASSKEY_REMOVED'
  | 'MFA_ENABLED'
  | 'MFA_DISABLED'
  | 'ADMIN_ROLE_CHANGED';

const EVENT_LABELS: Record<SecurityNotifyEvent, { cs: string; en: string }> = {
  PASSWORD_CHANGED: { cs: 'Heslo bylo změněno', en: 'Password was changed' },
  PASSWORD_RESET_BY_ADMIN: { cs: 'Administrátor vám nastavil nové heslo', en: 'An administrator set a new password for you' },
  PASSKEY_REGISTERED: { cs: 'Přidán nový Passkey', en: 'A new passkey was added' },
  PASSKEY_REMOVED: { cs: 'Passkey byl odebrán', en: 'A passkey was removed' },
  MFA_ENABLED: { cs: 'Dvoufázové ověření (TOTP) zapnuto', en: 'Two-factor authentication (TOTP) enabled' },
  MFA_DISABLED: { cs: 'Dvoufázové ověření (TOTP) vypnuto', en: 'Two-factor authentication (TOTP) disabled' },
  ADMIN_ROLE_CHANGED: { cs: 'Změna administrátorských rolí', en: 'Administrator roles changed' },
};

export const SECURITY_NOTIFY_EVENTS = new Set<string>(Object.keys(EVENT_LABELS));

export function getRequestFingerprint(req?: Request | null) {
  if (!req) return { ip: null as string | null, userAgent: null as string | null };
  let ip: string | null = null;
  try {
    ip = getClientIp(req) || null;
  } catch {
    ip = null;
  }
  const userAgent = String(req.headers.get('user-agent') || '').slice(0, 400) || null;
  return { ip, userAgent };
}

async function resolveUserEmail(userId: string, email?: string | null) {
  const direct = String(email || '').trim().toLowerCase();
  if (direct) return direct;
  try {
    const res = await getServerSupabase().auth.admin.getUserById(userId);
    return String(res.data?.user?.email || '').trim().toLowerCase() || null;
  } catch {
    return null;
  }
}

export async function logSecurityEvent(input: {
  userId: string;
  email?: string | null;
  event: string;
  req?: Request | null;
  details?: Record<string, unknown>;
}) {
  const { ip, userAgent } = getRequestFingerprint(input.req);
  const supabase = getServerSupabase();
  const details = sanitizeLogValue({ ...(input.details || {}), ip, user_agent: userAgent }) as Record<string, unknown>;
  const row = {
    user_id: input.userId,
    user_email: input.email || null,
    event: input.event,
    details,
    ip,
    user_agent: userAgent,
  };
  try {
    const res = await supabase.from('user_security_logs').insert([row]).select('id').single();
    if (res.error) {
      // Starší schéma bez sloupců ip/user_agent → IP a UA jsou i v details.
      const fallback = await supabase
        .from('user_security_logs')
        .insert([{ user_id: row.user_id, user_email: row.user_email, event: row.event, details: row.details }])
        .select('id')
        .single();
      return fallback.data?.id ? String(fallback.data.id) : null;
    }
    return res.data?.id ? String(res.data.id) : null;
  } catch {
    return null;
  }
}

/** Zapíše událost a zařadí bezpečnostní e-mail. Vrací stav pro diagnostiku, nikdy nehází. */
export async function recordSecurityEvent(input: {
  userId: string;
  email?: string | null;
  event: SecurityNotifyEvent;
  req?: Request | null;
  details?: Record<string, unknown>;
  detailCs?: string;
  detailEn?: string;
  lang?: 'cs' | 'en';
  notify?: boolean;
}) {
  const email = await resolveUserEmail(input.userId, input.email);
  const logId = await logSecurityEvent({
    userId: input.userId,
    email,
    event: input.event,
    req: input.req,
    details: input.details,
  });

  if (input.notify === false || !email) return { logId, queued: false as const };

  try {
    const { ip, userAgent } = getRequestFingerprint(input.req);
    const label = EVENT_LABELS[input.event];
    const lang = input.lang === 'en' ? 'en' : 'cs';
    const enq = await enqueueEmailTrigger({
      triggerKey: 'security_notification',
      toEmail: email,
      lang,
      vars: {
        email,
        eventLabelCs: label.cs,
        eventLabelEn: label.en,
        occurredAt: new Date().toISOString(),
        ip: ip || '',
        userAgent: userAgent || '',
        detailCs: input.detailCs || '',
        detailEn: input.detailEn || '',
        securityUrl: `${getPublicBaseUrl()}/${lang}/clen`,
      },
      meta: { source: 'security', event: input.event, user_id: input.userId, security_log_id: logId },
    });
    return { logId, queued: enq.ok === true };
  } catch {
    return { logId, queued: false as const };
  }
}
