import React from 'react';
import type { Metadata } from 'next';
import type { SiteModule } from '@/lib/content';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';
import { isMailerConfigured } from '@/lib/mailer';
import { getServerSupabase } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  return { title: (await getDictionary((await params).lang)).integrationsPage.status.title };
}

/** Veřejný stav služeb (INT-024): jen funguje / nefunguje. Externí monitor může sledovat /api/health. */
export default async function StatusPage({ params }: { params: Promise<{ lang: string }> }) {
  const lang = normalizeLocale((await params).lang);
  await ensureModuleVisible('integrations' as SiteModule, lang, `/${lang}/stav`);
  const t = (await getDictionary(lang)).integrationsPage.status;
  const runs = await getServerSupabase().from('cron_runs').select('ok');
  const rows: [string, boolean][] = [[t.web, true], [t.database, !runs.error], [t.email, isMailerConfigured()], [t.jobs, !runs.error && (runs.data ?? []).every((r) => r.ok)]];
  return (
    <div className="mx-auto max-w-xl space-y-4 px-4 py-10 text-black dark:text-white">
      <h1 className="border-b-2 border-black pb-5 text-3xl font-extrabold tracking-tight dark:border-white">{t.title}</h1>
      {rows.map(([label, ok]) => (
        <p key={label} className="flex justify-between rounded-xl border-2 border-black p-4 font-bold dark:border-white">
          <span>{label}</span>
          <span className={ok ? 'text-green-700 dark:text-green-400' : 'text-red-600 dark:text-red-400'}>{ok ? t.ok : t.down}</span>
        </p>
      ))}
    </div>
  );
}
