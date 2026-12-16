'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Notice from '@/app/components/ui/Notice';
import { inputClass, labelClass, primaryButtonClass } from '@/app/components/ui/formStyles';
import { useAuth } from '@/app/context/AuthContext';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { authFetch } from '@/lib/auth-fetch';
import { FIN_CATEGORIES, money } from '@/lib/finance';
import { fmt } from '@/lib/format';
import { getSupabase } from '@/lib/supabase';

type Data = { isMember: boolean; credit: number; travelRate: number; events: { id: string; title: string }[]; items: { id: string; kind: 'receipt' | 'travel' | 'advance'; amount: number; spent_on: string; status: 'submitted' | 'treasurer' | 'approved' | 'paid' | 'settled' | 'rejected'; note: string }[] };

/** Žádosti člena o proplacení účtenek, cestovní náhrady a zálohy. */
export default function Claims() {
  const dict = useDictionary();
  const t = dict.claimsPage;
  const lang = useLang();
  const { user } = useAuth();
  const client = useQueryClient();
  const [kind, setKind] = useState('receipt');
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const query = useQuery({ queryKey: ['finance', 'claims', user?.id], enabled: !!user, retry: false, queryFn: () => authFetch<Data>('/api/finance/reimbursements') });

  if (!user) return <Notice tone="info"><Link href={`/${lang}/prihlaseni?next=${encodeURIComponent(`/${lang}/clen/proplaceni`)}`} className="font-bold underline">{t.signIn}</Link></Notice>;
  if (query.isPending) return <p className="text-sm font-bold">{t.loading}</p>;
  if (query.isError || !query.data.isMember) return <Notice tone="info">{t.membersOnly}</Notice>;
  const data = query.data;

  const send = async (form: HTMLFormElement, confirmed: boolean) => {
    const body = new FormData(form);
    if (confirmed) body.set('confirm_duplicate', '1');
    setBusy(true);
    setMessage(null);
    const { data: auth } = await getSupabase().auth.getSession();
    const res = await fetch('/api/finance/reimbursements', { method: 'POST', headers: { Authorization: `Bearer ${auth.session?.access_token ?? ''}` }, body }).catch(() => null);
    setBusy(false);
    if (res?.ok) {
      form.reset();
      setKind('receipt');
      setMessage({ tone: 'success', text: t.sent });
      void client.invalidateQueries({ queryKey: ['finance', 'claims'] });
      return;
    }
    const code = ((await res?.json().catch(() => null)) as { error?: string } | null)?.error ?? 'generic';
    if (code === 'duplicate' && window.confirm(t.duplicateConfirm)) return send(form, true);
    setMessage({ tone: 'error', text: (t.errors as Record<string, string>)[code] ?? t.errors.generic });
  };

  return (
    <div className="space-y-6">
      {data.credit > 0 ? <Notice tone="info">{fmt(t.credit, { amount: money(data.credit) })}</Notice> : null}
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send(e.currentTarget, false);
        }}
        className="space-y-4 rounded-2xl border-2 border-black p-5 dark:border-white"
      >
        <label className={labelClass}>
          {t.kind}
          <select name="kind" value={kind} onChange={(e) => setKind(e.target.value)} className={inputClass}>
            {(['receipt', 'travel', 'advance'] as const).map((k) => <option key={k} value={k}>{t.kinds[k]}</option>)}
          </select>
        </label>
        {kind === 'travel' ? (
          <label className={labelClass}>{fmt(t.km, { rate: data.travelRate })}<input name="km" type="number" min={1} step="0.1" required className={inputClass} /></label>
        ) : (
          <>
            <label className={labelClass}>{t.amount}<input name="amount" type="number" min={1} step="0.01" required className={inputClass} /></label>
            <label className={labelClass}>
              {t.category}
              <select name="category" className={inputClass}>
                {FIN_CATEGORIES.map((c) => <option key={c} value={c}>{t.categories[c]}</option>)}
              </select>
            </label>
          </>
        )}
        <label className={labelClass}>{t.date}<input name="spent_on" type="date" required className={inputClass} /></label>
        <label className={labelClass}>
          {t.event}
          <select name="event_id" className={inputClass}>
            <option value="">—</option>
            {data.events.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}
          </select>
        </label>
        <label className={labelClass}>{t.account}<input name="account_number" required maxLength={40} placeholder="123456789/0800" className={inputClass} /></label>
        <label className={labelClass}>{t.note}<input name="note" required maxLength={500} className={inputClass} /></label>
        {kind !== 'advance' ? (
          <label className={labelClass}>{t.receipts}<input name="receipts" type="file" accept="image/*,application/pdf" multiple required={kind === 'receipt'} className={inputClass} /></label>
        ) : null}
        <button type="submit" className={primaryButtonClass} disabled={busy}>{t.submit}</button>
      </form>
      {data.items.length ? (
        <ul className="space-y-2">
          {data.items.map((i) => (
            <li key={i.id} className="rounded-xl border-2 border-black p-3 text-sm font-bold dark:border-white">
              {i.spent_on} · {t.kinds[i.kind]} · {money(Number(i.amount))} · {t.statuses[i.status]} · {i.note}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
