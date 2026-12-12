import type { Metadata } from 'next';
import { ListChecks } from 'lucide-react';
import PageHeader from '@/app/components/ui/PageHeader';
import { getDictionary } from '@/lib/get-dictionary';
import { loadChangelog } from '@/lib/changelog';
import ChangelogClient from './ChangelogClient';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { isSandboxEnv } from '@/lib/env/sandbox';

// Changelog = soubory v repu (data/changelog.json + changelog.auto.json) + DB záznamy (changelog_entries,
// např. dokončené položky roadmapy). DB část má 30s cache v paměti, kterou admin API při zápisu vyprázdní,
// takže nový záznam je vidět hned – stránka se proto renderuje dynamicky.
export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const en = lang === 'en';
  return {
    title: en ? 'Changelog · Pupen' : 'Changelog · Pupen',
    description: en ? 'What is new on the Pupen website and app, by date and version.' : 'Co je nového na webu a v aplikaci Pupen – podle data a verze.',
    alternates: { canonical: `/${lang}/changelog` },
    robots: { index: false, follow: false },
  };
}

export default async function ChangelogPage({ params }: { params: Promise<{ lang: string }> }) {
  // Veřejný changelog je dostupný jen v sandboxu; na produkci 404.
  if (!isSandboxEnv((await headers()).get('host'))) notFound();
  const { lang: rawLang } = await params;
  const lang = rawLang === 'en' ? 'en' : 'cs';
  const [dict, data] = await Promise.all([getDictionary(lang).catch(() => null), loadChangelog()]);
  const t = ((dict as Record<string, any> | null)?.changelogPage || {}) as Record<string, string>;

  return (
    <div className="min-h-screen bg-stone-50 dark:bg-stone-950 pt-16 pb-24">
      <div className="max-w-4xl mx-auto px-6">
        <PageHeader icon={ListChecks} badge={t.badge || 'Changelog'} title={t.title || 'Changelog'} subtitle={t.subtitle || ''} />
        <div className="mt-8">
          <ChangelogClient lang={lang} releases={data.releases} emptyLabel={t.empty || ''} />
        </div>
      </div>
    </div>
  );
}
