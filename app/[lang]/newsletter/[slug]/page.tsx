/* eslint-disable @next/next/no-img-element -- obrázky vložené do newsletteru */
import React from 'react';
import { notFound } from 'next/navigation';
import type { SiteModule } from '@/lib/content';
import { normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';
import type { Block } from '@/lib/newsletter';
import { getServerSupabase } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';

/** Archivované vydání (COM-016). Kreslí se z bloků jako React prvky, ne jako HTML. */
export default async function IssuePage({ params }: { params: Promise<{ lang: string; slug: string }> }) {
  const { lang: raw, slug } = await params;
  const lang = normalizeLocale(raw);
  await ensureModuleVisible('newsletter' as SiteModule, lang, `/${lang}/newsletter`);
  const { data } = await getServerSupabase().from('nl_campaigns').select('subject, blocks').eq('slug', slug).eq('public_archive', true).eq('status', 'sent').maybeSingle();
  if (!data) notFound();
  return (
    <article className="mx-auto max-w-2xl space-y-4 px-4 py-10 text-black dark:text-white">
      <h1 className="text-3xl font-extrabold tracking-tight">{data.subject}</h1>
      {(data.blocks as Block[]).map((b, i) => {
        if (b.type === 'heading') return <h2 key={i} className="text-xl font-extrabold">{b.text}</h2>;
        if (b.type === 'text') return <p key={i} className="whitespace-pre-line leading-relaxed">{b.text}</p>;
        if (b.type === 'divider') return <hr key={i} className="border-t-2 border-black dark:border-white" />;
        if (!/^https?:\/\//i.test(b.url)) return null;
        if (b.type === 'image') return <img decoding="async" loading="lazy" key={i} src={b.url} alt={b.text} className="max-w-full rounded-xl" />;
        return <p key={i}><a href={b.url} className="inline-block rounded-xl bg-green-600 px-5 py-3 font-bold text-white">{b.text || b.url}</a></p>;
      })}
    </article>
  );
}
