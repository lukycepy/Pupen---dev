'use client';

/* eslint-disable @next/next/no-img-element -- QR platba je data URI */

import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Minus, Plus } from 'lucide-react';
import Notice from '@/app/components/ui/Notice';
import { inputClass, labelClass, primaryButtonClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useAuth } from '@/app/context/AuthContext';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';
import { CLEANING_CHECKS, type CatalogItem, type InvConfig, type Loan } from '@/lib/inventory';
import { getSupabase } from '@/lib/supabase';

type CatalogData = { items: CatalogItem[]; config: Omit<InvConfig, 'iban'> };
type MyData = { isMember: boolean; loans: (Loan & { paymentQr: string | null })[]; keys: { id: string; name: string; holder: string | null; mine: boolean }[] };

const card = 'space-y-3 rounded-2xl border-2 border-black p-5 dark:border-white';
/** <input type="datetime-local"> → ISO; sloty po 15 minutách (INV-047). */
const iso = (value: string) => (value ? new Date(Math.round(new Date(value).getTime() / 900_000) * 900_000).toISOString() : '');

export default function Catalog() {
  const dict = useDictionary();
  const t = dict.inventoryPage;
  const lang = useLang();
  const { user } = useAuth();
  const client = useQueryClient();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [cart, setCart] = useState<Record<string, number>>({});
  const [note, setNote] = useState('');
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [busyFor, setBusyFor] = useState<string | null>(null);

  const ranged = iso(from) && iso(to) && iso(to) > iso(from);
  const catalog = useQuery({
    queryKey: ['inventory', ranged ? iso(from) : '', ranged ? iso(to) : ''],
    queryFn: async () => {
      const res = await fetch(`/api/inventory${ranged ? `?from=${encodeURIComponent(iso(from))}&to=${encodeURIComponent(iso(to))}` : ''}`);
      if (!res.ok) throw new Error(String(res.status));
      return (await res.json()) as CatalogData;
    },
  });
  const calendar = useQuery({
    queryKey: ['inventory', 'busy', busyFor],
    enabled: !!busyFor,
    queryFn: async () => (await (await fetch(`/api/inventory?item=${busyFor}`)).json()) as { busy?: { from: string; to: string; qty: number }[] },
  });
  const mine = useQuery({ queryKey: ['inventory', 'my', user?.id], enabled: !!user, queryFn: () => authFetch<MyData>('/api/inventory/my') });

  const errorText = (error: unknown) => {
    const code = (error as { code?: string; message?: string }).code ?? (error as Error).message;
    return (t.errors as Record<string, string>)[code] ?? t.errors.generic;
  };
  const done = (text: string) => {
    setMessage({ tone: 'success', text });
    void client.invalidateQueries({ queryKey: ['inventory'] });
  };
  const action = useMutation({
    mutationFn: ({ url, method, body }: { url: string; method: string; body: unknown }) => authFetch(url, { method, body: JSON.stringify(body) }),
    onSuccess: () => done(t.saved),
    onError: (e) => setMessage({ tone: 'error', text: errorText(e) }),
  });

  const when = (value: string) => new Date(value).toLocaleString(lang === 'en' ? 'en-GB' : 'cs-CZ', { timeZone: 'Europe/Prague', dateStyle: 'medium', timeStyle: 'short' });
  const items = catalog.data?.items ?? [];
  const lines = Object.entries(cart).filter(([, qty]) => qty > 0);
  const setQty = (id: string, qty: number, max: number) => setCart((c) => ({ ...c, [id]: Math.max(0, Math.min(max, qty)) }));
  const bundles = [...new Set(items.map((i) => i.bundle).filter(Boolean))];

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    action.mutate(
      { url: '/api/inventory/loans', method: 'POST', body: { from: iso(from), to: iso(to), items: lines.map(([id, qty]) => ({ id, qty })), note: note || undefined } },
      {
        onSuccess: () => {
          setCart({});
          setNote('');
          done(t.requested);
        },
      },
    );
  };

  const report = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const body = new FormData(form);
    const checks = body.getAll('check').map((c) => t.checks[c as (typeof CLEANING_CHECKS)[number]]);
    body.delete('check');
    if (checks.length) body.set('text', [checks.join(', '), body.get('text')].filter(Boolean).join(' · '));
    try {
      const { data } = await getSupabase().auth.getSession();
      const res = await fetch('/api/inventory/report', { method: 'POST', headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}` }, body });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'generic');
      form.reset();
      done(t.reported);
    } catch (error) {
      setMessage({ tone: 'error', text: errorText(error) });
    }
  };

  const hours = lang === 'en' ? catalog.data?.config.opening_hours_en || catalog.data?.config.opening_hours_cs : catalog.data?.config.opening_hours_cs;

  return (
    <div className="space-y-6">
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
      {hours ? (
        <p className="text-sm font-bold">
          {t.openingHours}: <span className="whitespace-pre-line font-medium">{hours}</span> · {catalog.data?.config.pickup_location}
        </p>
      ) : null}

      <div className={`${card} grid gap-4 sm:grid-cols-2 sm:space-y-0`}>
        <label className={labelClass}>
          {t.from}
          <input type="datetime-local" step={900} value={from} onChange={(e) => setFrom(e.target.value)} className={inputClass} />
        </label>
        <label className={labelClass}>
          {t.to}
          <input type="datetime-local" step={900} value={to} onChange={(e) => setTo(e.target.value)} className={inputClass} />
        </label>
      </div>

      {bundles.length && ranged ? (
        <div className="flex flex-wrap gap-2">
          {bundles.map((b) => (
            <button key={b} type="button" className={smallButtonClass} onClick={() => setCart((c) => ({ ...c, ...Object.fromEntries(items.filter((i) => i.bundle === b && i.available).map((i) => [i.id, 1])) }))}>
              <Plus size={14} aria-hidden="true" />
              {fmt(t.addBundle, { name: b })}
            </button>
          ))}
        </div>
      ) : null}

      {catalog.isError ? <Notice tone="error">{t.errors.generic}</Notice> : null}
      {!catalog.isPending && !items.length ? <Notice tone="info">{t.empty}</Notice> : null}
      <ul className="grid gap-4 md:grid-cols-2">
        {items.map((item) => (
          <li key={item.id} className={card}>
            <p className="font-extrabold">{item.name}</p>
            <p className="text-xs font-black uppercase tracking-widest text-green-700 dark:text-green-400">
              {t.categories[item.category]} · {item.room}
              {item.requires_training ? ` · ${t.training}` : ''}
            </p>
            {item.description ? <p className="text-sm font-medium text-stone-600 dark:text-stone-300">{item.description}</p> : null}
            {item.accessories.length ? <p className="text-xs font-medium">{fmt(t.accessories, { list: item.accessories.join(', ') })}</p> : null}
            <p className="text-sm font-bold">
              {fmt(t.price, { member: item.price_member_czk, external: item.price_external_czk })}
              {item.deposit_czk ? ` · ${fmt(t.deposit, { amount: item.deposit_czk })}` : ''}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {item.manual_url ? (
                <a href={item.manual_url} target="_blank" rel="noopener noreferrer" className={smallButtonClass}>
                  {t.manual}
                </a>
              ) : null}
              <button type="button" className={smallButtonClass} aria-expanded={busyFor === item.id} onClick={() => setBusyFor(busyFor === item.id ? null : item.id)}>
                {t.availability}
              </button>
              {ranged && user ? (
                <span className="ml-auto flex items-center gap-2">
                  <button type="button" aria-label={`${t.remove}: ${item.name}`} className={smallButtonClass} onClick={() => setQty(item.id, (cart[item.id] ?? 0) - 1, item.available ?? 0)}>
                    <Minus size={14} aria-hidden="true" />
                  </button>
                  <span className="min-w-6 text-center font-black">{cart[item.id] ?? 0}</span>
                  <button type="button" aria-label={`${t.add}: ${item.name}`} className={smallButtonClass} disabled={(cart[item.id] ?? 0) >= (item.available ?? 0)} onClick={() => setQty(item.id, (cart[item.id] ?? 0) + 1, item.available ?? 0)}>
                    <Plus size={14} aria-hidden="true" />
                  </button>
                </span>
              ) : null}
            </div>
            {item.available !== null ? <p className="text-xs font-bold">{fmt(t.free, { n: item.available, total: item.quantity })}</p> : null}
            {busyFor === item.id ? (
              <ul className="space-y-1 text-xs font-medium">
                {calendar.data?.busy?.length ? (
                  calendar.data.busy.map((b, i) => (
                    <li key={i}>
                      {when(b.from)} – {when(b.to)} ({b.qty}×)
                    </li>
                  ))
                ) : (
                  <li>{t.noReservations}</li>
                )}
              </ul>
            ) : null}
          </li>
        ))}
      </ul>

      {!user ? (
        <Notice tone="info">
          <Link href={`/${lang}/prihlaseni?next=${encodeURIComponent(`/${lang}/pujcovna`)}`} className="font-bold underline">
            {t.signIn}
          </Link>
        </Notice>
      ) : !ranged ? (
        <Notice tone="info">{t.pickTerm}</Notice>
      ) : null}
      {user && ranged && lines.length ? (
        <form onSubmit={submit} className={card}>
          <h2 className="text-lg font-extrabold">{t.cart}</h2>
          <ul className="text-sm font-bold">
            {lines.map(([id, qty]) => (
              <li key={id}>
                {qty}× {items.find((i) => i.id === id)?.name}
              </li>
            ))}
          </ul>
          <label className={labelClass}>
            {t.note}
            <textarea rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} />
          </label>
          <button type="submit" className={primaryButtonClass} disabled={action.isPending}>
            {t.submit}
          </button>
        </form>
      ) : null}

      {mine.data?.loans.length ? (
        <section className="space-y-3">
          <h2 className="text-xl font-extrabold">{t.myLoans}</h2>
          {mine.data.loans.map((loan) => (
            <div key={loan.id} className={card}>
              <p className="font-extrabold">
                {t.statuses[loan.status]} · {when(loan.starts_at)} – {when(loan.ends_at)}
              </p>
              <p className="text-sm font-medium">{loan.items.map((i) => `${i.qty}× ${i.name}`).join(', ')}</p>
              {loan.paymentQr ? (
                <div>
                  <p className="text-sm font-bold">{fmt(t.pay, { fee: loan.fee_czk, deposit: loan.deposit_czk, vs: loan.vs })}</p>
                  <img src={loan.paymentQr} alt={t.payQr} width={200} height={200} className="rounded-xl border-2 border-black bg-white p-2 dark:border-white" />
                </div>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <Link href={`/${lang}/pujcovna/protokol/${loan.id}`} className={smallButtonClass}>
                  {t.protocol}
                </Link>
                {loan.status === 'requested' || loan.status === 'approved' ? (
                  <button type="button" className={smallButtonClass} disabled={action.isPending} onClick={() => action.mutate({ url: `/api/inventory/loans/${loan.id}`, method: 'PATCH', body: { action: 'cancel' } })}>
                    {t.cancel}
                  </button>
                ) : null}
                {loan.status === 'approved' || loan.status === 'issued' ? (
                  <button type="button" className={smallButtonClass} disabled={action.isPending} onClick={() => action.mutate({ url: `/api/inventory/loans/${loan.id}`, method: 'PATCH', body: { action: 'extend', to: new Date(Date.parse(loan.ends_at) + 86_400_000).toISOString() } })}>
                    {t.extend}
                  </button>
                ) : null}
              </div>
              {loan.status === 'issued' ? (
                <form onSubmit={report} className="space-y-2">
                  <input type="hidden" name="kind" value="fault" />
                  <label className={labelClass}>
                    {t.faultItem}
                    <select name="item_id" className={inputClass}>
                      {loan.items.map((i) => (
                        <option key={i.item_id} value={i.item_id}>
                          {i.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <input name="text" required maxLength={1000} placeholder={t.faultText} aria-label={t.faultText} className={inputClass} />
                  <input name="photo" type="file" accept="image/*" capture="environment" aria-label={t.photo} className={inputClass} />
                  <button type="submit" className={smallButtonClass}>
                    {t.reportFault}
                  </button>
                </form>
              ) : null}
            </div>
          ))}
        </section>
      ) : null}

      {mine.data?.isMember ? (
        <section className="space-y-3">
          <h2 className="text-xl font-extrabold">{t.clubroom}</h2>
          <div className="flex flex-wrap gap-2">
            {(['coffee', 'paper', 'soap'] as const).map((key) => (
              <button
                key={key}
                type="button"
                className={smallButtonClass}
                onClick={() => {
                  const body = new FormData();
                  body.set('kind', 'shortage');
                  body.set('text', t.shortage[key]);
                  void (async () => {
                    const { data } = await getSupabase().auth.getSession();
                    const res = await fetch('/api/inventory/report', { method: 'POST', headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}` }, body });
                    setMessage(res.ok ? { tone: 'success', text: t.reported } : { tone: 'error', text: t.errors.generic });
                  })();
                }}
              >
                {t.shortage[key]}
              </button>
            ))}
          </div>
          <form onSubmit={report} className={card}>
            <h3 className="font-extrabold">{t.cleaning}</h3>
            <input type="hidden" name="kind" value="cleaning" />
            {CLEANING_CHECKS.map((c) => (
              <label key={c} className="flex items-center gap-2 text-sm font-bold">
                <input type="checkbox" name="check" value={c} className="h-5 w-5" />
                {t.checks[c]}
              </label>
            ))}
            <input name="text" maxLength={500} placeholder={t.note} aria-label={t.note} className={inputClass} />
            <input name="photo" type="file" accept="image/*" capture="environment" aria-label={t.photo} className={inputClass} />
            <button type="submit" className={smallButtonClass}>
              {t.sendCleaning}
            </button>
          </form>
          {mine.data.keys.length ? (
            <ul className="space-y-2">
              {mine.data.keys.map((k) => (
                <li key={k.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-black p-3 text-sm font-bold dark:border-white">
                  {k.name}: {k.holder ?? t.keyNobody}
                  {!k.mine ? (
                    <button
                      type="button"
                      className={smallButtonClass}
                      onClick={() => {
                        const body = new FormData();
                        body.set('kind', 'key_handover');
                        body.set('item_id', k.id);
                        body.set('text', k.name);
                        void (async () => {
                          const { data } = await getSupabase().auth.getSession();
                          const res = await fetch('/api/inventory/report', { method: 'POST', headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}` }, body });
                          if (res.ok) done(t.saved);
                          else setMessage({ tone: 'error', text: t.errors.generic });
                        })();
                      }}
                    >
                      {t.haveKey}
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
