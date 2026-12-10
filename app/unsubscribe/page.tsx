import React, { Suspense } from 'react';
import UnsubscribeClient from './UnsubscribeClient';
import { isUnsubscribeTokenAccepted, verifyUnsubscribeToken } from '@/lib/newsletter/unsubscribe-token';

type SearchParams = Record<string, string | string[] | undefined>;

function first(v: string | string[] | undefined) {
  return String(Array.isArray(v) ? v[0] || '' : v || '').trim();
}

export default async function UnsubscribePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const sp = await searchParams;
  const email = first(sp.email).toLowerCase();
  // Podpis odkazu se ověřuje už na serveru: neplatný odkaz rovnou ukáže chybu (API ho stejně odmítne).
  const tokenStatus = email ? verifyUnsubscribeToken(email, first(sp.t)) : 'missing';
  const linkValid = !email || isUnsubscribeTokenAccepted(tokenStatus);

  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-white dark:bg-black flex items-center justify-center p-6">
          <div className="bg-white dark:bg-black border-2 border-black dark:border-white rounded-[3rem] p-10 w-full max-w-lg">
            <div className="text-black dark:text-white font-bold">Načítám…</div>
          </div>
        </div>
      }
    >
      <UnsubscribeClient linkValid={linkValid} />
    </Suspense>
  );
}
