import type { Metadata } from 'next';
import Link from 'next/link';
import { Vote } from 'lucide-react';
import PageIntro, { PageShell } from '@/app/components/content/PageIntro';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';
import { isPollFinished, isPollOpen, POLL_COLUMNS, pollTitle, type Poll } from '@/lib/polls';
import { getReaderSupabase } from '@/lib/public-content';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const t = (await getDictionary(lang)).pollsPage;
  return { title: t.metaTitle, description: t.subtitle, alternates: { canonical: `/${lang}/ankety` } };
}

async function listPolls(): Promise<Poll[]> {
  const client = await getReaderSupabase();
  if (!client) return [];
  try {
    const { data, error } = await client.from('polls').select(POLL_COLUMNS).in('status', ['open', 'closed']).order('created_at', { ascending: false }).limit(100);
    if (error) throw error;
    return (data ?? []) as Poll[];
  } catch (error) {
    console.error('[ankety]', error instanceof Error ? error.message : error);
    return [];
  }
}

/** Veřejné ankety (VOT-010): otevřené nahoře, uzavřené jako archiv. */
export default async function PollsPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: rawLang } = await params;
  const lang = normalizeLocale(rawLang);
  await ensureModuleVisible('polls', lang, `/${lang}/ankety`);
  const t = (await getDictionary(lang)).pollsPage;
  const polls = await listPolls();
  const open = polls.filter((p) => isPollOpen(p));
  const upcoming = polls.filter((p) => !isPollOpen(p) && !isPollFinished(p));
  const closed = polls.filter((p) => isPollFinished(p));

  const list = (items: Poll[], badge: string) => (
    <ul className="grid gap-3 sm:grid-cols-2">
      {items.map((p) => (
        <li key={p.id}>
          <Link
            href={`/${lang}/ankety/${p.slug}`}
            className="flex h-full flex-col gap-2 rounded-2xl border-2 border-black bg-white p-5 transition hover:border-green-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 dark:border-white dark:bg-black dark:hover:border-green-500"
          >
            <span className="text-[10px] font-black uppercase tracking-[0.14em] text-green-700 dark:text-green-400">
              {badge} · {t.kinds[p.kind]}
            </span>
            <span className="text-lg font-extrabold text-black dark:text-white">{pollTitle(p, lang)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );

  return (
    <PageShell>
      <PageIntro compact icon={Vote} badge={t.badge} title={t.title} subtitle={t.subtitle} />
      {!polls.length ? <p className="text-sm font-bold text-stone-500 dark:text-stone-400">{t.empty}</p> : null}
      {open.length ? (
        <section className="space-y-3">
          <h2 className="text-lg font-extrabold text-black dark:text-white">{t.openTitle}</h2>
          {list(open, t.openBadge)}
        </section>
      ) : null}
      {upcoming.length ? (
        <section className="space-y-3">
          <h2 className="text-lg font-extrabold text-black dark:text-white">{t.upcomingTitle}</h2>
          {list(upcoming, t.upcomingBadge)}
        </section>
      ) : null}
      {closed.length ? (
        <section className="space-y-3">
          <h2 className="text-lg font-extrabold text-black dark:text-white">{t.closedTitle}</h2>
          {list(closed, t.closedBadge)}
        </section>
      ) : null}
    </PageShell>
  );
}
