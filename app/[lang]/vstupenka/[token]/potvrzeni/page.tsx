import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PageShell } from '@/app/components/content/PageIntro';
import { formatDate, pick } from '@/lib/content';
import { canCertificate } from '@/lib/event-extras';
import { loadEventExtrasAdmin } from '@/lib/event-extras-server';
import { fmt } from '@/lib/format';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';
import { TICKET_TOKEN_RE, ticketPath } from '@/lib/registrations';
import { getTicketByToken } from '@/lib/registrations-server';
import PrintButton from './PrintButton';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ lang: string; token: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  const dict = await getDictionary(lang);
  return { title: dict.ticketPage.certificate.metaTitle, robots: { index: false, follow: false }, referrer: 'no-referrer' };
}

/**
 * Potvrzení o účasti (EVT-046): jen pro odbavenou vstupenku akce se zapnutou volbou; přístup přes tajný token.
 * PDF se tvoří tiskem z prohlížeče (bez externích služeb, CUST-005).
 */
export default async function CertificatePage({ params }: Props) {
  const { lang: rawLang, token } = await params;
  const lang = normalizeLocale(rawLang);
  await ensureModuleVisible('events', lang, ticketPath(lang, token));
  let data: { ticket: NonNullable<Awaited<ReturnType<typeof getTicketByToken>>>; allowed: boolean } | null = null;
  try {
    const ticket = TICKET_TOKEN_RE.test(token) ? await getTicketByToken(token) : null;
    if (ticket) data = { ticket, allowed: canCertificate(ticket, await loadEventExtrasAdmin(ticket.event.id)) };
  } catch (error) {
    console.error('[potvrzeni]', error instanceof Error ? error.message : error);
  }
  if (!data?.allowed) notFound();
  const { ticket } = data;
  const dict = await getDictionary(lang);
  const t = dict.ticketPage.certificate;
  const title = pick(ticket.event as unknown as Record<string, unknown>, 'title', lang);

  return (
    <PageShell>
      <div className="mx-auto w-full max-w-2xl space-y-6">
        <article className="space-y-6 rounded-[2rem] border-2 border-black p-10 text-center dark:border-white print:border-black">
          <p className="text-xs font-black uppercase tracking-[0.2em] text-green-700 dark:text-green-400">Pupen</p>
          <h1 className="text-3xl font-extrabold tracking-tight text-black dark:text-white">{t.title}</h1>
          <p className="text-base font-medium text-stone-700 dark:text-stone-300">{t.intro}</p>
          <p className="text-2xl font-extrabold text-black dark:text-white">{ticket.full_name}</p>
          <p className="text-base font-medium text-stone-700 dark:text-stone-300">{fmt(t.body, { title, date: formatDate(ticket.event.starts_at, lang, { dateStyle: 'long' }) })}</p>
          <p className="text-sm font-medium text-stone-600 dark:text-stone-400">{fmt(t.verified, { date: formatDate(ticket.checked_in_at!, lang) })}</p>
          <p className="pt-8 text-sm font-bold text-black dark:text-white">{t.signature}</p>
        </article>
        <PrintButton label={t.print} />
      </div>
    </PageShell>
  );
}
