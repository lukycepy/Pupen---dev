'use client';

/* eslint-disable @next/next/no-img-element -- QR kód je lokálně vygenerovaná data URI */
import React, { useEffect, useState } from 'react';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { authFetch } from '@/lib/auth-fetch';
import { formatDate } from '@/lib/content';
import { fmt } from '@/lib/format';

type FeeData = { fee: { period: string; amount: number; status: 'unpaid' | 'paid' | 'exempt'; due_on: string | null; paid_on: string | null; vs: string | null } | null; qr?: string | null };

/** Stav členského příspěvku; u nezaplaceného QR platba s variabilním symbolem. Bez vypsaného příspěvku se nezobrazí. */
export default function FeeCard() {
  const t = useDictionary().memberPortal.fee;
  const lang = useLang();
  const [data, setData] = useState<FeeData | null>(null);
  useEffect(() => {
    authFetch<FeeData>('/api/members/fee').then(setData).catch(() => setData(null));
  }, []);
  const fee = data?.fee;
  if (!fee) return null;
  const paid = fee.status !== 'unpaid';
  return (
    <section className="space-y-3 rounded-2xl border-2 border-black p-5 text-black dark:border-white dark:text-white">
      <h3 className="text-lg font-extrabold">{fmt(t.title, { period: fee.period })}</h3>
      <p className={`inline-flex rounded-lg border-2 px-2 py-1 text-xs font-black uppercase tracking-[0.1em] ${paid ? 'border-green-600 bg-green-600 text-white dark:border-green-500 dark:bg-green-500 dark:text-black' : 'border-red-600 text-red-700 dark:border-red-500 dark:text-red-400'}`}>
        {fee.status === 'exempt' ? t.exempt : paid ? t.paid : t.unpaid}
      </p>
      <p className="text-sm font-medium">
        {paid ? (fee.paid_on ? fmt(t.paidOn, { date: formatDate(fee.paid_on, lang) }) : '') : fmt(t.amountDue, { amount: String(fee.amount), date: fee.due_on ? formatDate(fee.due_on, lang) : '—' })}
      </p>
      {!paid && data?.qr ? (
        <div className="flex flex-wrap items-center gap-4">
          <img src={data.qr} alt={t.qrAlt} width={160} height={160} className="rounded-xl border-2 border-black bg-white p-1 dark:border-white" />
          <p className="text-sm font-medium">{fmt(t.vs, { vs: fee.vs ?? '' })}</p>
        </div>
      ) : null}
    </section>
  );
}
