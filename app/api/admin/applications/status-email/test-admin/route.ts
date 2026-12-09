import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { getMailerWithSettingsOrQueueTransporter, getSenderFromSettings, getApplicationStatusNotificationEmailsFromSettings, getApplicationNewNotificationEmailsFromSettings, getApplicationNotificationEmailsFromSettings } from '@/lib/email/mailer';
import { renderEmailTemplateWithDbOverride } from '@/lib/email/render';
import { sendMailWithQueueFallback } from '@/lib/email/queue';
import { stripHtmlToText } from '@/lib/richtext-shared';

export const runtime = 'nodejs';

interface ProfileEmailRow {
  email?: string | null;
}

function toRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Error';
}

function cleanEmails(list: unknown) {
  return Array.isArray(list) ? Array.from(new Set(list.map((x) => String(x || '').trim().toLowerCase()).filter((x) => x.includes('@')))) : [];
}

async function resolveStatusAdminRecipients(supabase: ReturnType<typeof getServerSupabase>) {
  // Čerstvě z DB (getEmailSettingsCached má 60s cache → test hned po uložení by šel na staré adresy).
  // Pořadí jako u ostré notifikace: „Změna stavu“ → „Nová přihláška“ → starší pole → admin profily.
  try {
    const fresh = await supabase
      .from('email_settings')
      .select('application_notification_emails_status, application_notification_emails_new, application_notification_emails')
      .limit(1)
      .maybeSingle();
    const row = (fresh.error ? null : fresh.data) as Record<string, unknown> | null;
    if (row) {
      for (const key of ['application_notification_emails_status', 'application_notification_emails_new', 'application_notification_emails']) {
        const list = cleanEmails(row[key]);
        if (list.length) return list;
      }
    }
  } catch {}

  const configured = await getApplicationStatusNotificationEmailsFromSettings().catch(() => []);
  const cleaned = Array.isArray(configured) ? configured.map((x) => String(x).trim().toLowerCase()).filter(Boolean) : [];
  if (cleaned.length) return cleaned;

  const configuredNew = await getApplicationNewNotificationEmailsFromSettings().catch(() => []);
  const cleanedNew = Array.isArray(configuredNew) ? configuredNew.map((x) => String(x).trim().toLowerCase()).filter(Boolean) : [];
  if (cleanedNew.length) return cleanedNew;

  const configuredLegacy = await getApplicationNotificationEmailsFromSettings().catch(() => []);
  const cleanedLegacy = Array.isArray(configuredLegacy) ? configuredLegacy.map((x) => String(x).trim().toLowerCase()).filter(Boolean) : [];
  if (cleanedLegacy.length) return cleanedLegacy;

  const { data } = await supabase.from('profiles').select('email').or('is_admin.eq.true,can_manage_admins.eq.true').limit(200);
  return (Array.isArray(data) ? (data as ProfileEmailRow[]) : [])
    .map((row) => String(row.email || '').trim().toLowerCase())
    .filter(Boolean);
}

interface SampleApplicationRow {
  id?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  full_name?: string | null;
  name?: string | null;
  email?: string | null;
  university_email?: string | null;
  rejection_reason?: string | null;
  decision_reason?: string | null;
}

/** Poslední skutečná přihláška pro realistický náhled; v prázdné DB (sandbox) ukázková testovací přihláška. */
async function loadSampleApplication(supabase: ReturnType<typeof getServerSupabase>, lang: 'cs' | 'en') {
  try {
    const res = await supabase
      .from('applications')
      .select('id, first_name, last_name, full_name, name, email, university_email, rejection_reason, decision_reason')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    const row = (res.error ? null : res.data) as SampleApplicationRow | null;
    if (row) {
      const full = String(row.full_name || row.name || '').trim();
      const [fFirst, ...fRest] = full.split(/\s+/);
      const firstName = String(row.first_name || fFirst || '').trim();
      const lastName = String(row.last_name || fRest.join(' ') || '').trim();
      const email = String(row.email || row.university_email || '').trim();
      if (firstName || lastName || email) {
        return {
          source: 'latest_application' as const,
          id: row.id ? String(row.id) : null,
          firstName,
          lastName,
          email,
          reason: String(row.rejection_reason || row.decision_reason || '').trim(),
        };
      }
    }
  } catch {}
  return {
    source: 'generated_sample' as const,
    id: null,
    firstName: lang === 'en' ? 'Test' : 'Jan',
    lastName: lang === 'en' ? 'Applicant' : 'Novák (test)',
    email: 'uchazec.test@example.com',
    reason: '',
  };
}

export async function POST(req: Request) {
  try {
    // Dříve: bez ENABLE_EMAIL_TESTS=true vracel endpoint 404 „Not Found“ (proměnná na VPS nikde není nastavená).
    // Endpoint je chráněný admin guardem a posílá jen na nastavené interní adresy notifikací → gate odstraněn.
    const { user, profile } = await requireAdmin(req);
    if (!profile?.is_admin && !profile?.can_manage_admins) throw new Error('Forbidden');

    const body = toRecord(await req.json().catch(() => ({})));
    const lang = body.lang === 'en' ? 'en' : 'cs';
    const status = body.status === 'rejected' ? 'rejected' : 'approved';

    const supabase = getServerSupabase();
    const recipients = await resolveStatusAdminRecipients(supabase);
    if (!recipients.length) return NextResponse.json({ error: 'Nejsou nastavení příjemci notifikací.' }, { status: 400 });

    const transporter = await getMailerWithSettingsOrQueueTransporter();
    const from = await getSenderFromSettings('membership');
    const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://pupen.org';
    const adminLink = `${baseUrl}/${lang}/admin/dashboard?tab=applications`;

    const sample = await loadSampleApplication(supabase, lang);
    const reason = String(body.reason || sample.reason || (lang === 'en' ? 'Sample rejection reason (test).' : 'Ukázkový důvod zamítnutí (test).')).trim();

    const rendered = await renderEmailTemplateWithDbOverride('application_status_admin', {
      toEmail: sample.email,
      firstName: sample.firstName,
      lastName: sample.lastName,
      status,
      reason: status === 'rejected' ? reason : '',
      adminLink,
      lang,
    });
    const subject = `[TEST] ${rendered.subject}`;
    const html = rendered.html;

    const r = await sendMailWithQueueFallback({
      transporter,
      supabase,
      meta: { kind: 'application_status_admin_test', status },
      message: {
        from,
        to: recipients.join(','),
        subject,
        html,
        text: stripHtmlToText(html),
        replyTo: 'info@pupen.org',
        headers: { 'X-Pupen-Category': 'application', 'X-Pupen-Template': 'application_status_admin_test' },
      },
    });
    if (!r.ok && !r.queued) throw r.error;

    await supabase
      .from('admin_logs')
      .insert([
        {
          admin_email: user.email || 'admin',
          admin_name: user.user_metadata?.full_name || user.email || 'admin',
          action: 'APPLICATION_STATUS_EMAIL_TEST_SENT',
          target_id: null,
          details: { recipients, status, queued: !r.ok && !!r.queued, sample: sample.source, sample_application_id: sample.id },
        },
      ])
      .throwOnError();

    return NextResponse.json({ ok: true, status, recipients, from, queued: !r.ok && !!r.queued, sample: sample.source });
  } catch (error: unknown) {
    const message = getErrorMessage(error);
    const status = message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
