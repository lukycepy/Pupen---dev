import React from 'react';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import StatusBoard from '@/app/components/site/StatusBoard';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { checkServices } from '@/lib/status-server';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Stav služeb – Pupen', robots: { index: true, follow: false } };

/**
 * Samostatná stavová stránka bez hlavní navigace. Proxy na ni přepíše každý požadavek na hostitele `status.*`
 * (např. status.pupen.org); jazyk podle hlavičky Accept-Language.
 */
export default async function StatusSitePage() {
  const accept = (await headers()).get('accept-language') ?? '';
  const lang = normalizeLocale(/^\s*en/i.test(accept) ? 'en' : 'cs');
  const t = (await getDictionary(lang)).integrationsPage.status;
  return (
    <main>
      <StatusBoard report={await checkServices()} labels={t} lang={lang} />
    </main>
  );
}
