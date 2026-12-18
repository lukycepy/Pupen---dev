'use client';

import React from 'react';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Notice from '@/app/components/ui/Notice';
import { primaryButtonClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';
import type { Loan } from '@/lib/inventory';

/** Předávací protokol s elektronickým potvrzením (INV-043); PDF vznikne tiskem z prohlížeče. */
export default function ProtocolPage() {
  const { loanId } = useParams<{ loanId: string }>();
  const t = useDictionary().inventoryPage;
  const lang = useLang();
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['inventory', 'loan', loanId], queryFn: () => authFetch<{ loan: Loan; own: boolean }>(`/api/inventory/loans/${loanId}`), retry: false });
  const confirm = useMutation({
    mutationFn: () => authFetch(`/api/inventory/loans/${loanId}`, { method: 'PATCH', body: JSON.stringify({ action: 'confirm' }) }),
    onSuccess: () => void client.invalidateQueries({ queryKey: ['inventory', 'loan', loanId] }),
  });
  if (query.isPending) return <p className="p-6 text-sm font-bold">{t.loading}</p>;
  if (query.isError) return <div className="mx-auto max-w-xl p-6"><Notice tone="error">{t.errors.generic}</Notice></div>;
  const { loan, own } = query.data;
  const when = (v: string) => new Date(v).toLocaleString(lang === 'en' ? 'en-GB' : 'cs-CZ', { timeZone: 'Europe/Prague', dateStyle: 'medium', timeStyle: 'short' });
  return (
    <article className="mx-auto max-w-2xl space-y-4 bg-white p-6 text-black dark:bg-black dark:text-white">
      <h1 className="text-2xl font-extrabold">{t.protocolTitle}</h1>
      <p className="text-sm font-bold">
        {loan.borrower_name} · {when(loan.starts_at)} – {when(loan.ends_at)} · {t.statuses[loan.status]}
      </p>
      <table className="w-full border-2 border-black text-sm dark:border-white">
        <tbody>
          {loan.items.map((i) => (
            <tr key={i.item_id} className="border-b-2 border-black dark:border-white">
              <td className="p-2 font-bold">{i.qty}×</td>
              <td className="p-2">
                <span className="font-bold">{i.name}</span>
                {i.accessories.length ? <span className="block text-xs">{fmt(t.accessories, { list: i.accessories.join(', ') })}</span> : null}
                {i.condition_note ? <span className="block text-xs">{i.condition_note}</span> : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-sm">{fmt(t.pay, { fee: loan.fee_czk, deposit: loan.deposit_czk, vs: loan.vs })}</p>
      <p className="text-sm font-bold">{loan.confirmed_at ? fmt(t.confirmedAt, { date: when(loan.confirmed_at) }) : t.notConfirmed}</p>
      <div className="flex gap-2 print:hidden">
        {own && !loan.confirmed_at && ['approved', 'issued'].includes(loan.status) ? (
          <button type="button" className={primaryButtonClass} disabled={confirm.isPending} onClick={() => confirm.mutate()}>
            {t.confirm}
          </button>
        ) : null}
        <button type="button" className={smallButtonClass} onClick={() => window.print()}>
          {t.print}
        </button>
      </div>
    </article>
  );
}
