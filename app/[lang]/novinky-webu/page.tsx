import React from 'react';
import { readDeployChangelog } from '@/lib/deploy-changelog';
import type { Metadata } from 'next';
import type { SiteModule } from '@/lib/content';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';
import { getServerSupabase } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  return { title: (await getDictionary((await params).lang)).analyticsPage.changelog.title };
}

/** Veřejná roadmapa a seznam změn (DEV-003): jen položky označené jako veřejné. */
export default async function ChangelogPage({ params }: { params: Promise<{ lang: string }> }) {
  const lang = normalizeLocale((await params).lang);
  await ensureModuleVisible('analytics' as SiteModule, lang, `/${lang}/novinky-webu`);
  const t = (await getDictionary(lang)).analyticsPage.changelog;
  const deployed = await readDeployChangelog();
  const { data } = await getServerSupabase().from('roadmap_items').select('id, title_cs, title_en, note_cs, note_en, status, done_on').eq('is_public', true).order('done_on', { ascending: false }).limit(200);
  return (
    <div className="workspace mx-auto max-w-2xl space-y-6 px-4 py-10 text-black dark:text-white">
      <h1 className="border-b-2 border-black pb-5 text-3xl font-extrabold tracking-tight dark:border-white">{t.title}</h1>
      {data?.length ? null : <p className="text-sm font-bold">{t.empty}</p>}
      {(['doing', 'planned', 'done'] as const).map((status) => {
        const rows = (data ?? []).filter((r) => r.status === status);
        return rows.length ? (
          <section key={status} className="space-y-2">
            <h2 className="text-xl font-extrabold">{t[status]}</h2>
            {rows.map((r) => (
              <article key={r.id as string} className="rounded-xl border-2 border-black p-3 text-sm dark:border-white">
                <p className="font-bold">{(lang === 'en' ? r.title_en : '') || r.title_cs}</p>
                <p className="whitespace-pre-line">{(lang === 'en' ? r.note_en : '') || r.note_cs}</p>
                {r.done_on ? <p className="text-xs">{new Date(r.done_on as string).toLocaleDateString(lang === 'en' ? 'en-GB' : 'cs-CZ', { timeZone: 'Europe/Prague' })}</p> : null}
              </article>
            ))}
          </section>
        ) : null;
      })}
      {deployed.length ? (
        <section className="space-y-2">
          <h2 className="text-xl font-extrabold">{t.deployed}</h2>
          {deployed.map((day) => (
            <article key={day.date} className="rounded-xl border-2 border-black p-3 text-sm dark:border-white">
              <p className="font-bold">{new Date(day.date).toLocaleDateString(lang === 'en' ? 'en-GB' : 'cs-CZ', { timeZone: 'Europe/Prague' })}</p>
              <p>{day.areas.map((a) => t.areas[a as keyof typeof t.areas] ?? a).join(', ')}</p>
              {day.migrations.length ? <p className="text-xs">{`${t.schema}: ${day.migrations.join(', ')}`}</p> : null}
            </article>
          ))}
        </section>
      ) : null}
    </div>
  );
}
