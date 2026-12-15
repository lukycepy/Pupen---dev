import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Vote } from 'lucide-react';
import PageIntro, { PageShell } from '@/app/components/content/PageIntro';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';
import { pollDescription, pollTitle, type Poll, type PollOption } from '@/lib/polls';
import { readPollBySlug } from '@/lib/polls-server';
import { getReaderSupabase } from '@/lib/public-content';
import PollVote from './PollVote';

export const dynamic = 'force-dynamic';

async function loadPoll(slug: string): Promise<(Poll & { options: PollOption[] }) | null> {
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return null;
  const client = await getReaderSupabase();
  if (!client) return null;
  try {
    const poll = await readPollBySlug(client, slug);
    return poll && poll.status !== 'draft' ? poll : null;
  } catch (error) {
    console.error('[ankety/[slug]]', error instanceof Error ? error.message : error);
    return null;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ lang: string; slug: string }> }): Promise<Metadata> {
  const { lang, slug } = await params;
  const t = (await getDictionary(lang)).pollsPage;
  const poll = await loadPoll(slug);
  return { title: poll ? `${pollTitle(poll, lang)} | ${t.metaTitle}` : t.metaTitle, alternates: { canonical: `/${lang}/ankety/${slug}` } };
}

export default async function PollPage({ params }: { params: Promise<{ lang: string; slug: string }> }) {
  const { lang: rawLang, slug } = await params;
  const lang = normalizeLocale(rawLang);
  await ensureModuleVisible('polls', lang, `/${lang}/ankety/${slug}`);
  const poll = await loadPoll(slug);
  if (!poll) notFound();
  const t = (await getDictionary(lang)).pollsPage;
  return (
    <PageShell narrow>
      <PageIntro compact icon={Vote} badge={t.kinds[poll.kind]} title={pollTitle(poll, lang)} subtitle={pollDescription(poll, lang) || undefined} />
      <PollVote slug={poll.slug} />
    </PageShell>
  );
}
