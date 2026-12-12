import { getMailerWithSettingsOrQueueTransporter, getSenderFromSettings } from '@/lib/email/mailer';
import { buildUnsubscribeUrl } from '@/lib/newsletter/unsubscribe-token';
import { renderEmailTemplateWithDbOverride } from '@/lib/email/render';
import { sendMailWithQueueFallback } from '@/lib/email/queue';
import { addUtmToEmailHtml } from '@/lib/email/utm';
import { stripHtmlToText } from '@/lib/richtext-shared';
import type { getServerSupabase } from '@/lib/supabase-server';

export type MailAttachment = { filename: string; path: string };
export type CampaignRecipient = { to: string; subject: string; variant: '' | 'a' | 'b' };
export type SendTotals = { sent: number; queued: number; failed: number };

export function normalizeAttachment(input: unknown): MailAttachment | null {
  const a = (input || {}) as { name?: unknown; url?: unknown };
  const filename = typeof a.name === 'string' ? a.name.trim() : '';
  const path = typeof a.url === 'string' ? a.url.trim() : '';
  return filename && path ? { filename, path } : null;
}

export async function sendWithConcurrency<T>(items: T[], worker: (item: T) => Promise<'sent' | 'queued'>, concurrency: number, delayMs = 0): Promise<SendTotals> {
  const queue = [...items];
  const results: SendTotals = { sent: 0, queued: 0, failed: 0 };
  const runners = Array.from({ length: Math.max(1, Math.min(concurrency, items.length || 1)) }).map(async () => {
    while (queue.length) {
      const item = queue.shift() as T;
      try {
        const r = await worker(item);
        if (r === 'queued') results.queued += 1;
        else results.sent += 1;
      } catch {
        results.failed += 1;
      }
      if (delayMs > 0 && queue.length > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  });
  await Promise.all(runners);
  return results;
}

/**
 * Rozešle jednu kampaň daným příjemcům (šablona, UTM + tracking, List-Unsubscribe, fronta jako fallback).
 * Max. 3 paralelní požadavky a 100 ms pauza – ochrana před rate limitem SMTP providera.
 */
export async function sendNewsletterToRecipients(opts: {
  supabase: ReturnType<typeof getServerSupabase>;
  campaignId: string;
  html: string;
  recipients: CampaignRecipient[];
  attachments?: MailAttachment[];
}) {
  const { supabase, campaignId, html } = opts;
  const transporter = await getMailerWithSettingsOrQueueTransporter();
  const from = await getSenderFromSettings('newsletter');
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://pupen.org';
  const preheader = stripHtmlToText(html).slice(0, 140);

  return sendWithConcurrency(
    opts.recipients,
    async ({ to, subject, variant }) => {
      const unsubPageUrl = buildUnsubscribeUrl(to, { baseUrl, campaignId, variant });
      const preferencesLink = buildUnsubscribeUrl(to, { baseUrl });
      const { html: wrappedHtml, subject: wrappedSubject } = await renderEmailTemplateWithDbOverride('newsletter', {
        subject,
        preheader,
        html,
        unsubLink: unsubPageUrl,
        preferencesLink,
        variant,
      });
      const trackedHtml = addUtmToEmailHtml(wrappedHtml, {
        baseUrl,
        campaign: campaignId,
        source: 'newsletter',
        medium: 'email',
        email: to,
        content: variant ? `subject_${variant}` : '',
        variant,
      });
      const r = await sendMailWithQueueFallback({
        transporter,
        supabase,
        meta: { kind: 'newsletter', campaignId, variant },
        message: {
          from,
          to,
          subject: wrappedSubject,
          html: trackedHtml,
          text: stripHtmlToText(trackedHtml),
          replyTo: 'info@pupen.org',
          attachments: opts.attachments || [],
          headers: {
            'X-Pupen-Category': 'newsletter',
            'X-Pupen-Campaign': campaignId,
            'List-Unsubscribe': `<${unsubPageUrl}>, <mailto:info@pupen.org?subject=unsubscribe>`,
            'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
          },
        },
      });
      if (r.ok) return 'sent';
      if (r.queued) return 'queued';
      throw r.error;
    },
    3,
    100,
  );
}
