import React from 'react';
import type { Metadata } from 'next';
import StatusBoard from '@/app/components/site/StatusBoard';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { checkServices } from '@/lib/status-server';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  return { title: (await getDictionary((await params).lang)).integrationsPage.status.title };
}

/** Veřejný stav služeb (INT-024). Stránka je veřejná vždy, ukazuje jen ok / problém / nenastaveno. Externí monitor sleduje /api/health. */
export default async function StatusPage({ params }: { params: Promise<{ lang: string }> }) {
  const lang = normalizeLocale((await params).lang);
  const t = (await getDictionary(lang)).integrationsPage.status;
  const external = process.env.NEXT_PUBLIC_STATUS_URL;
  return (
    <>
      <StatusBoard report={await checkServices()} labels={t} lang={lang} />
      {external ? (
        <p className="mx-auto max-w-xl px-4 pb-10 text-sm font-bold">
          <a href={external} className="text-green-700 underline-offset-4 hover:underline dark:text-green-400">{external.replace(/^https?:\/\//, '')}</a>
        </p>
      ) : null}
    </>
  );
}
