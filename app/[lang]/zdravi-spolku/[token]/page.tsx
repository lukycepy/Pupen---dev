import React from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { loadAnalyticsConfig, loadSummary } from '@/lib/analytics-server';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { robots: { index: false }, referrer: 'no-referrer' };

/** Sdílený přehled pro děkanát (DEV-044): jen souhrnná čísla, přístup tajným odkazem, který jde kdykoli zrušit. */
export default async function HealthPage({ params }: { params: Promise<{ lang: string; token: string }> }) {
  const { lang: raw, token } = await params;
  if (!/^[a-f0-9]{48}$/.test(token)) notFound();
  const config = await loadAnalyticsConfig().catch(() => null);
  if (config?.share_token !== token) notFound();
  const t = (await getDictionary(normalizeLocale(raw))).analyticsPage.health;
  const s = await loadSummary(365);
  const cards: [string, number][] = [[t.events, s.events], [t.members, s.members], [t.registrations, s.funnel.registrations], [t.attended, s.funnel.attended], [t.participants, s.retention[0]], [t.returning, s.retention[1]]];
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-10 text-black dark:text-white">
      <h1 className="text-3xl font-extrabold tracking-tight">{t.title}</h1>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {cards.map(([label, value]) => (
          <li key={label} className="rounded-2xl border-2 border-black p-4 dark:border-white">
            <p className="text-3xl font-extrabold">{value}</p>
            <p className="text-sm font-bold">{label}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
