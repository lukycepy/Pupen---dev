import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PageShell } from '@/app/components/content/PageIntro';
import { formatDate, pick } from '@/lib/content';
import { fmt } from '@/lib/format';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';
import { findTransfer } from '@/lib/ticket-transfer-server';
import AcceptForm from './AcceptForm';

type Props = { params: Promise<{ lang: string; code: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  const dict = await getDictionary(lang);
  return { title: dict.ticketPage.transferLink.metaTitle, robots: { index: false, follow: false }, referrer: 'no-referrer' };
}

/** Převzetí vstupenky podle jednorázového odkazu (48 h). Neplatný nebo vypršelý odkaz = 404. */
export default async function TransferAcceptPage({ params }: Props) {
  const { lang: raw, code } = await params;
  const lang = normalizeLocale(raw);
  await ensureModuleVisible('events', lang, `/${lang}/vstupenka/prevod/${code}`);
  const transfer = await findTransfer(code).catch(() => null);
  if (!transfer || transfer.registration.status === 'cancelled' || transfer.registration.checked_in_at) notFound();
  const t = (await getDictionary(lang)).ticketPage.transferLink;
  const ev = transfer.registration.event;
  return (
    <PageShell>
      <div className="mx-auto max-w-xl space-y-6 px-4 py-12">
        <h1 className="text-3xl font-extrabold text-black dark:text-white">{t.acceptTitle}</h1>
        <p className="text-sm font-medium text-stone-700 dark:text-stone-300">
          {fmt(t.acceptIntro, { title: pick(ev as unknown as Record<string, unknown>, 'title', lang), when: formatDate(ev.starts_at, lang, { dateStyle: 'full', timeStyle: 'short' }) })}
        </p>
        <AcceptForm code={code} />
      </div>
    </PageShell>
  );
}
