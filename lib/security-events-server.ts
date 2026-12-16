import { createHmac } from 'node:crypto';
import { getDictionary } from '@/lib/get-dictionary';
import { isMailerConfigured, sendMail } from '@/lib/mailer';
import { LOGIN_ALERT_WINDOW_MS, shouldAlert } from '@/lib/security-events';
import { getServerSupabase } from '@/lib/supabase-server';

function secret(): string | null {
  const s = process.env.SECURITY_LOG_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  return s && s.length >= 16 ? s : null;
}

function hash(kind: 'subject' | 'ip', value: string): string | null {
  const key = secret();
  return key ? createHmac('sha256', key).update(`${kind}:${value.trim().toLowerCase()}`).digest('hex') : null;
}

/**
 * Zapíše neúspěšné přihlášení a při překročení prahu upozorní majitele účtu e-mailem (AUT-039).
 * Účet se záměrně NEpozastavuje (útočník by tím mohl zamknout cizí účet). Selhání zápisu nikdy nevyhodí chybu.
 */
export async function recordFailedLogin(identifier: string, ip: string | null): Promise<void> {
  try {
    const subject = hash('subject', identifier);
    if (!subject) return;
    const supabase = getServerSupabase();
    const { error } = await supabase.from('security_events').insert({ kind: 'login_failed', subject_hash: subject, ip_hash: ip ? hash('ip', ip) : null });
    if (error) throw error;

    const since = new Date(Date.now() - LOGIN_ALERT_WINDOW_MS).toISOString();
    const { count } = await supabase.from('security_events').select('id', { count: 'exact', head: true }).eq('kind', 'login_failed').eq('subject_hash', subject).gte('created_at', since);
    const { data: last } = await supabase.from('security_events').select('created_at').eq('kind', 'login_alert').eq('subject_hash', subject).order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (!shouldAlert(count ?? 0, (last?.created_at as string | undefined) ?? null)) return;

    await supabase.from('security_events').insert({ kind: 'login_alert', subject_hash: subject });
    if (!identifier.includes('@') || !isMailerConfigured()) return;
    const { data: profile } = await supabase.from('profiles').select('email').ilike('email', identifier.trim().replace(/[\\%_]/g, (c) => `\\${c}`)).maybeSingle();
    if (!profile?.email) return;
    const [cs, en] = await Promise.all([getDictionary('cs'), getDictionary('en')]);
    await sendMail({
      to: [profile.email as string],
      subject: `${cs.securityEmails.alertSubject} / ${en.securityEmails.alertSubject}`,
      text: `${cs.securityEmails.alertText}\n\n---\n\n${en.securityEmails.alertText}`,
    });
  } catch (error) {
    console.error('[security-events]', error instanceof Error ? error.message : error);
  }
}
