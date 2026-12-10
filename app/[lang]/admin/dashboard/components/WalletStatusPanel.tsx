'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Wallet, CheckCircle2, XCircle, KeyRound, RefreshCcw } from 'lucide-react';
import { supabase } from '@/lib/supabase';

type ProviderStatus = { configured: boolean; present: string[]; missing: string[]; problems: string[] };
type WalletStatus = {
  apple: ProviderStatus;
  google: ProviderStatus;
  signing: { source: 'env' | 'derived' | 'none'; envName: string };
};

/**
 * Stav Apple/Google Wallet a HMAC podpisu QR. Server vrací jen NÁZVY proměnných a zda soubory existují –
 * žádné hodnoty klíčů ani cesty se do prohlížeče neposílají.
 */
export default function WalletStatusPanel({ lang = 'cs' }: { lang?: 'cs' | 'en' }) {
  const cs = lang !== 'en';
  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ['admin_wallet_status'],
    queryFn: async () => {
      const { data: s } = await supabase.auth.getSession();
      const token = s.session?.access_token;
      if (!token) throw new Error('Unauthorized');
      const resp = await fetch('/api/admin/tickets/wallet-status', { headers: { Authorization: `Bearer ${token}` } });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(String(json?.error || resp.status));
      return json as WalletStatus;
    },
  });

  const provider = (title: string, status: ProviderStatus | undefined, hint: string) => (
    <div className="rounded-2xl border border-stone-200 dark:border-stone-800 p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="font-black text-stone-900 dark:text-white">{title}</div>
        {status?.configured ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 text-emerald-700 px-3 py-1 text-xs font-black">
            <CheckCircle2 size={14} /> {cs ? 'Aktivní' : 'Active'}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 rounded-full bg-stone-100 text-stone-600 px-3 py-1 text-xs font-black">
            <XCircle size={14} /> {cs ? 'Nenastaveno' : 'Not configured'}
          </span>
        )}
      </div>
      {status?.present?.length ? (
        <div className="mt-3 text-xs">
          <div className="font-black text-stone-500 uppercase tracking-wider">{cs ? 'Nastaveno' : 'Set'}</div>
          <ul className="mt-1 space-y-0.5 font-mono text-emerald-700">{status.present.map((n) => <li key={n}>✓ {n}</li>)}</ul>
        </div>
      ) : null}
      {status?.missing?.length ? (
        <div className="mt-3 text-xs">
          <div className="font-black text-stone-500 uppercase tracking-wider">{cs ? 'Chybí' : 'Missing'}</div>
          <ul className="mt-1 space-y-0.5 font-mono text-red-600">{status.missing.map((n) => <li key={n}>✗ {n}</li>)}</ul>
        </div>
      ) : null}
      {status?.problems?.length ? (
        <ul className="mt-3 space-y-0.5 text-xs font-bold text-amber-700">{status.problems.map((n) => <li key={n}>⚠ {n}</li>)}</ul>
      ) : null}
      <p className="mt-3 text-xs text-stone-500 font-medium">{hint}</p>
    </div>
  );

  return (
    <section className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-[2rem] p-6 shadow-sm space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-lg font-black text-stone-900 dark:text-white flex items-center gap-2">
          <Wallet size={20} className="text-emerald-600" />
          {cs ? 'Apple / Google Wallet a podpis QR' : 'Apple / Google Wallet & QR signing'}
        </h3>
        <button type="button" onClick={() => refetch()} className="inline-flex items-center gap-1 text-xs font-black text-stone-500 hover:text-stone-900">
          <RefreshCcw size={14} className={isFetching ? 'animate-spin' : ''} /> {cs ? 'Obnovit' : 'Refresh'}
        </button>
      </div>
      {isLoading ? <div className="text-sm text-stone-400">…</div> : null}
      {isError ? <div className="text-sm font-bold text-red-600">{cs ? 'Stav se nepodařilo načíst.' : 'Failed to load status.'}</div> : null}
      {data ? (
        <>
          <div className="rounded-2xl bg-stone-50 dark:bg-stone-950 p-4 text-sm flex items-start gap-3">
            <KeyRound size={18} className="mt-0.5 text-emerald-600 shrink-0" />
            <div>
              <div className="font-black">
                {cs ? 'HMAC podpis QR vstupenek' : 'Ticket QR HMAC signing'}:{' '}
                {data.signing.source === 'env'
                  ? cs ? 'vlastní klíč' : 'dedicated key'
                  : data.signing.source === 'derived'
                    ? cs ? 'odvozený klíč (funkční)' : 'derived key (working)'
                    : cs ? 'vypnuto' : 'disabled'}
              </div>
              <div className="text-xs text-stone-500 font-medium mt-1">
                {data.signing.source === 'env'
                  ? cs ? `Používá se ${data.signing.envName}.` : `Using ${data.signing.envName}.`
                  : cs
                    ? `Doporučeno nastavit ${data.signing.envName} (náhodný řetězec ≥ 32 znaků). Bez něj se klíč odvozuje ze service role klíče.`
                    : `Recommended: set ${data.signing.envName} (random string ≥ 32 chars). Otherwise the key is derived from the service role key.`}
              </div>
            </div>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {provider(
              'Apple Wallet (.pkpass)',
              data.apple,
              cs
                ? 'Certifikát Pass Type ID (PEM) + klíč + Apple WWDR G4 z Apple Developer účtu. Bez nich vrací /api/rsvp/wallet/apple stav 503 WALLET_NOT_CONFIGURED.'
                : 'Pass Type ID certificate (PEM) + key + Apple WWDR G4 from the Apple Developer account. Without them /api/rsvp/wallet/apple returns 503 WALLET_NOT_CONFIGURED.',
            )}
            {provider(
              'Google Wallet',
              data.google,
              cs
                ? 'Issuer ID z Google Pay & Wallet Console + service account (JSON) s rolí Wallet Object Issuer. Bez nich vrací /api/rsvp/wallet/google stav 503.'
                : 'Issuer ID from the Google Pay & Wallet Console + a service account (JSON) with the Wallet Object Issuer role. Without them /api/rsvp/wallet/google returns 503.',
            )}
          </div>
        </>
      ) : null}
    </section>
  );
}
