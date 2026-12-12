import type { Metadata } from 'next';
import Link from 'next/link';
import { getDictionary } from '@/lib/get-dictionary';
import { getServerSupabase } from '@/lib/supabase-server';
import type { ArchiveIssue } from '@/lib/newsletter/archive';

export const revalidate = 300;

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const t = (await getDictionary(lang)).newsletterArchive as Record<string, string>;
  return { title: `Pupen – ${t.title}`, description: t.lead };
}

/** Veřejný archiv rozeslaných newsletterů (jen kampaně označené k zveřejnění). */
export default async function NewsletterArchivePage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: raw } = await params;
  const lang = raw === 'en' ? 'en' : 'cs';
  const t = (await getDictionary(lang)).newsletterArchive as Record<string, string>;
  let issues: ArchiveIssue[] = [];
  try {
    const res = await getServerSupabase()
      .from('newsletter')
      .select('id, subject, sent_at')
      .eq('is_public_archive', true)
      .not('sent_at', 'is', null)
      .order('sent_at', { ascending: false })
      .limit(200);
    issues = (res.data || []) as ArchiveIssue[];
  } catch {
    issues = [];
  }
  const fmt = (d: string) => new Date(d).toLocaleDateString(lang === 'en' ? 'en-GB' : 'cs-CZ', { day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <div className="bg-white px-5 py-12 text-black dark:bg-black dark:text-white">
      <div className="mx-auto max-w-3xl space-y-8">
        <header className="space-y-3">
          <h1 className="text-4xl font-black tracking-tighter md:text-5xl">{t.title}</h1>
          <p className="text-lg font-medium">{t.lead}</p>
        </header>
        {issues.length ? (
          <ol className="space-y-3">
            {issues.map((i) => (
              <li key={i.id}>
                <Link href={`/${lang}/newsletter/archiv/${i.id}`} className="block rounded-2xl border-2 border-black p-4 transition hover:border-green-600 dark:border-white">
                  <time dateTime={i.sent_at} className="text-[10px] font-black uppercase tracking-widest text-stone-500">{fmt(i.sent_at)}</time>
                  <p className="mt-1 text-lg font-black">{i.subject}</p>
                </Link>
              </li>
            ))}
          </ol>
        ) : (
          <p className="font-medium text-stone-500">{t.empty}</p>
        )}
      </div>
    </div>
  );
}
