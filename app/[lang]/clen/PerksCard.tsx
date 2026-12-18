'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Notice from '@/app/components/ui/Notice';
import { smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';
import { downloadWithAuth } from '@/lib/office-client';
import { authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';

const card = 'space-y-3 rounded-2xl border-2 border-black p-5 text-black dark:border-white dark:text-white';

/** Google Wallet, body z hodin a Pupen Wrapped; co není zapnuté, se nezobrazí. */
export default function PerksCard() {
  const t = useDictionary().perksPage;
  const client = useQueryClient();
  const wallet = useQuery({ queryKey: ['members', 'wallet'], queryFn: () => authFetch<{ url: string | null; apple?: boolean }>('/api/members/wallet'), retry: false });
  const points = useQuery({ queryKey: ['members', 'points'], queryFn: () => authFetch<{ enabled: boolean; hours?: number; value?: number; codes?: string[] }>('/api/members/points'), retry: false });
  const wrapped = useQuery({ queryKey: ['ai', 'wrapped'], queryFn: () => authFetch<{ enabled: boolean; events?: number; hours?: number }>('/api/ai/wrapped'), retry: false });
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const redeem = async () => {
    setError(false);
    await authFetch('/api/members/points', { method: 'POST' }).catch(() => setError(true));
    void client.invalidateQueries({ queryKey: ['members', 'points'] });
  };
  const generate = async () => {
    setBusy(true);
    setError(false);
    try {
      const { id } = await authFetch<{ id: string }>('/api/ai/wrapped', { method: 'POST' });
      for (let i = 0; i < 120; i++) {
        const job = await authFetch<{ status: string; output: string }>(`/api/ai/wrapped?job=${id}`);
        if (job.status === 'done') return setComment(job.output);
        if (job.status === 'error') break;
        await new Promise((r) => setTimeout(r, 2500));
      }
      setError(true);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {wallet.data?.apple ? <button type="button" className={smallButtonClass} onClick={() => void downloadWithAuth('/api/members/wallet/apple', 'pupen-clen.pkpass')}>{t.appleWallet}</button> : null}
      {wallet.data?.apple ? <button type="button" className={smallButtonClass} onClick={() => void downloadWithAuth('/api/members/wallet/apple', 'pupen-clen.pkpass')} title={t.pkpassHint}>{t.pkpass}</button> : null}
      {wallet.data?.url ? <a href={wallet.data.url} target="_blank" rel="noopener noreferrer" className={smallButtonClass}>{t.wallet}</a> : null}
      {points.data?.enabled ? (
        <section className={card}>
          <h2 className="text-xl font-extrabold">{t.pointsTitle}</h2>
          <p className="text-sm font-medium">{fmt(t.points, { hours: points.data.hours ?? 0, value: points.data.value ?? 0 })}</p>
          {points.data.hours ? <button type="button" className={smallButtonClass} onClick={() => window.confirm(t.redeemConfirm) && void redeem()}>{t.redeem}</button> : null}
          {points.data.codes?.map((c) => <p key={c} className="font-mono text-sm font-bold">{c}</p>)}
        </section>
      ) : null}
      {wrapped.data?.enabled ? (
        <section className={card}>
          <h2 className="text-xl font-extrabold">{t.wrappedTitle}</h2>
          <p className="text-sm font-medium">{fmt(t.wrapped, { events: wrapped.data.events ?? 0, hours: wrapped.data.hours ?? 0 })}</p>
          {comment ? <p className="whitespace-pre-line text-sm">{comment}<span className="mt-1 block text-xs font-bold">{t.generated}</span></p> : <button type="button" className={smallButtonClass} disabled={busy} onClick={() => void generate()}>{busy ? t.working : t.generate}</button>}
        </section>
      ) : null}
      {error ? <Notice tone="error">{t.error}</Notice> : null}
    </>
  );
}
