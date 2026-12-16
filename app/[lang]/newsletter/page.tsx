import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import SubscribeForm from './SubscribeForm';
import type { SiteModule } from '@/lib/content';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';
import { getServerSupabase } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  return { title: (await getDictionary((await params).lang)).newsletterPage.title };
}

/** Přihlášení k odběru, veřejný archiv (COM-016), tiskové zprávy a „Napsali o nás“ (COM-021/042). */
export default async function NewsletterPage({ params }: { params: Promise<{ lang: string }> }) {
  const lang = normalizeLocale((await params).lang);
  await ensureModuleVisible('newsletter' as SiteModule, lang, `/${lang}/newsletter`);
  const t = (await getDictionary(lang)).newsletterPage;
  const db = getServerSupabase();
  const [archive, press] = await Promise.all([
    db.from('nl_campaigns').select('slug, subject, sent_at').eq('public_archive', true).eq('status', 'sent').order('sent_at', { ascending: false }).limit(50),
    db.from('pr_press').select('id, kind, title, url, body, published_on').eq('is_public', true).order('published_on', { ascending: false }).limit(50),
  ]);
  const card = 'block rounded-xl border-2 border-black p-3 text-sm font-bold dark:border-white';
  return (
    <div className="workspace mx-auto max-w-2xl space-y-8 px-4 py-10 text-black dark:text-white">
      <h1 className="border-b-2 border-black pb-5 text-3xl font-extrabold tracking-tight dark:border-white">{t.title}</h1>
      <SubscribeForm />
      {archive.data?.length ? (
        <section className="space-y-2">
          <h2 className="text-xl font-extrabold">{t.archive}</h2>
          {archive.data.map((c) => (
            <Link key={c.slug as string} href={`/${lang}/newsletter/${c.slug}`} className={`${card} hover:border-green-600`}>{c.subject}</Link>
          ))}
        </section>
      ) : null}
      {(['release', 'mention'] as const).map((kind) => {
        const rows = (press.data ?? []).filter((p) => p.kind === kind);
        return rows.length ? (
          <section key={kind} className="space-y-2">
            <h2 className="text-xl font-extrabold">{t.press[kind]}</h2>
            {rows.map((p) => (
              <article key={p.id as string} className={card}>
                {p.url ? <a href={p.url as string} target="_blank" rel="noopener noreferrer" className="underline">{p.title}</a> : <p>{p.title}</p>}
                {p.body ? <p className="whitespace-pre-line font-medium">{p.body}</p> : null}
              </article>
            ))}
          </section>
        ) : null;
      })}
    </div>
  );
}
