import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getDictionary } from '@/lib/get-dictionary';
import { getServerSupabase } from '@/lib/supabase-server';
import { sanitizeArchiveHtml } from '@/lib/newsletter/archive';
import { stripHtmlToText } from '@/lib/richtext-shared';

export const revalidate = 300;

type Issue = { id: string; subject: string; html: string; sent_at: string };

async function loadIssue(id: string): Promise<Issue | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  try {
    const res = await getServerSupabase()
      .from('newsletter')
      .select('id, subject, html, sent_at')
      .eq('id', id)
      .eq('is_public_archive', true)
      .not('sent_at', 'is', null)
      .maybeSingle();
    return (res.data as Issue | null) || null;
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ lang: string; id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const issue = await loadIssue(id);
  if (!issue) return { title: 'Pupen – newsletter' };
  return { title: `${issue.subject} – Pupen newsletter`, description: stripHtmlToText(issue.html).slice(0, 160) };
}

/** Čistý veřejný náhled vydání – sanitizovaný obsah bez trackování. */
export default async function NewsletterIssuePage({ params }: { params: Promise<{ lang: string; id: string }> }) {
  const { lang: raw, id } = await params;
  const lang = raw === 'en' ? 'en' : 'cs';
  const issue = await loadIssue(id);
  if (!issue) notFound();
  const t = (await getDictionary(lang)).newsletterArchive as Record<string, string>;
  const html = sanitizeArchiveHtml(issue.html);

  return (
    <div className="bg-white px-5 py-12 text-black dark:bg-black dark:text-white">
      <article className="mx-auto max-w-2xl space-y-6">
        <Link href={`/${lang}/newsletter/archiv`} className="text-sm font-bold underline">← {t.back}</Link>
        <header className="space-y-2">
          <time dateTime={issue.sent_at} className="text-[10px] font-black uppercase tracking-widest text-stone-500">
            {new Date(issue.sent_at).toLocaleDateString(lang === 'en' ? 'en-GB' : 'cs-CZ', { day: 'numeric', month: 'long', year: 'numeric' })}
          </time>
          <h1 className="text-3xl font-black tracking-tighter md:text-4xl">{issue.subject}</h1>
        </header>
        <div className="prose prose-stone max-w-none dark:prose-invert [&_img]:h-auto [&_img]:max-w-full" dangerouslySetInnerHTML={{ __html: html }} />
        <footer className="rounded-2xl border-2 border-black p-4 text-sm font-bold dark:border-white">
          {t.subscribeCta} <Link href={`/${lang}#newsletter`} className="underline">{t.subscribeLink}</Link>
        </footer>
      </article>
    </div>
  );
}
