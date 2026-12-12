'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Ticket, XCircle, Send } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import { WalletButtons, type WalletLinks } from '@/app/components/WalletButtons';

type Info = {
  registration: { name: string | null; email: string | null; status: string; checkedIn: boolean; attendees: string[]; teamName: string | null; plusOneName: string | null };
  event: { id: string; title: string; titleEn: string | null; date: string | null; location: string | null };
  deadline: string | null;
  canCancel: boolean;
  canTransfer: boolean;
  wallet?: WalletLinks;
};

export default function ManageRegistrationClient({ lang }: { lang: 'cs' | 'en' }) {
  const t = useDictionary().ticketingManage;
  const [token, setToken] = useState('');
  const [info, setInfo] = useState<Info | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [done, setDone] = useState<'' | 'cancelled' | 'transferred'>('');
  const [busy, setBusy] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const errText = (code: string) => (t.errors as Record<string, string>)[code] || t.errors.generic;

  const load = useCallback(async (tk: string) => {
    setLoading(true);
    try {
      const r = await fetch(`/api/rsvp/manage?t=${encodeURIComponent(tk)}&lang=${lang}`, { cache: 'no-store' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'generic');
      setInfo(j as Info);
    } catch (e) {
      setError(errText(e instanceof Error ? e.message : ''));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const tk = new URLSearchParams(window.location.search).get('t') || '';
    setToken(tk);
    if (tk) void load(tk);
    else {
      setLoading(false);
      setError(t.errors.MANAGE_NOT_FOUND);
    }
  }, [load, t.errors.MANAGE_NOT_FOUND]);

  const act = async (action: 'cancel' | 'transfer') => {
    setBusy(true);
    setError('');
    try {
      const r = await fetch('/api/rsvp/manage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ t: token, action, name, email, lang }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'generic');
      setDone(action === 'cancel' ? 'cancelled' : 'transferred');
    } catch (e) {
      setError(errText(e instanceof Error ? e.message : ''));
    } finally {
      setBusy(false);
      setConfirmCancel(false);
    }
  };

  const dt = (v: string | null) => (v ? new Date(v).toLocaleString(lang === 'en' ? 'en-GB' : 'cs-CZ', { timeZone: 'Europe/Prague' }) : '—');
  const input = 'w-full rounded-2xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 px-4 py-3 font-bold placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500';

  return (
    <main className="max-w-2xl mx-auto px-4 py-16">
      <h1 className="text-3xl font-black text-stone-900 dark:text-white flex items-center gap-3 mb-6">
        <Ticket className="text-green-600 dark:text-green-400" /> {t.title}
      </h1>
      {loading ? (
        <div className="py-16 flex justify-center"><Loader2 className="animate-spin text-stone-400" /></div>
      ) : done ? (
        <div role="status" className="rounded-3xl border-2 border-green-600 bg-green-50 dark:bg-green-950/40 p-6 font-bold text-green-900 dark:text-green-100">
          {done === 'cancelled' ? t.doneCancelled : t.doneTransferred}
        </div>
      ) : info ? (
        <div className="space-y-6">
          <section className="rounded-3xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 p-6">
            <div className="text-xl font-black text-stone-900 dark:text-white">{(lang === 'en' && info.event.titleEn) || info.event.title}</div>
            <div className="text-sm font-bold text-stone-600 dark:text-stone-300 mt-1">{dt(info.event.date)}{info.event.location ? ` · ${info.event.location}` : ''}</div>
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
              <div><dt className="text-[10px] font-black uppercase tracking-widest text-stone-500 dark:text-stone-400">{t.holder}</dt><dd className="font-bold text-stone-900 dark:text-stone-100">{info.registration.name}</dd></div>
              <div><dt className="text-[10px] font-black uppercase tracking-widest text-stone-500 dark:text-stone-400">{t.status}</dt><dd className="font-bold text-stone-900 dark:text-stone-100">{(t.statuses as Record<string, string>)[info.registration.status] || info.registration.status}</dd></div>
              {info.registration.teamName ? <div className="col-span-2"><dt className="text-[10px] font-black uppercase tracking-widest text-stone-500 dark:text-stone-400">{t.team}</dt><dd className="font-bold text-stone-900 dark:text-stone-100">{info.registration.teamName} · {info.registration.attendees.join(', ')}</dd></div> : null}
              {info.registration.plusOneName ? <div className="col-span-2"><dt className="text-[10px] font-black uppercase tracking-widest text-stone-500 dark:text-stone-400">{t.plusOne}</dt><dd className="font-bold text-stone-900 dark:text-stone-100">{info.registration.plusOneName}</dd></div> : null}
            </dl>
            {info.deadline ? <p className="mt-4 text-xs font-bold text-stone-600 dark:text-stone-300">{t.deadline}: {dt(info.deadline)}</p> : null}
          </section>

          <WalletButtons links={info.wallet || null} />

          {info.canTransfer ? (
            <section className="rounded-3xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 p-6 space-y-3">
              <h2 className="font-black text-stone-900 dark:text-white">{t.transferTitle}</h2>
              <p className="text-sm text-stone-600 dark:text-stone-300">{t.transferHint}</p>
              <input className={input} value={name} onChange={(e) => setName(e.target.value)} placeholder={t.newName} aria-label={t.newName} />
              <input className={input} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t.newEmail} aria-label={t.newEmail} />
              <button type="button" disabled={busy || !name.trim() || !email.trim()} onClick={() => act('transfer')} className="inline-flex items-center gap-2 rounded-2xl bg-green-700 text-white px-5 py-3 font-black disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-400">
                {busy ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />} {t.transferBtn}
              </button>
            </section>
          ) : null}

          {info.canCancel ? (
            <section className="rounded-3xl border border-red-200 dark:border-red-800 bg-white dark:bg-stone-900 p-6 space-y-3">
              <h2 className="font-black text-stone-900 dark:text-white">{t.cancelTitle}</h2>
              {confirmCancel ? (
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={busy} onClick={() => act('cancel')} className="rounded-2xl bg-red-700 text-white px-5 py-3 font-black disabled:opacity-40">{t.cancelConfirm}</button>
                  <button type="button" onClick={() => setConfirmCancel(false)} className="rounded-2xl border border-stone-300 dark:border-stone-600 text-stone-800 dark:text-stone-100 px-5 py-3 font-black">{t.back}</button>
                </div>
              ) : (
                <button type="button" onClick={() => setConfirmCancel(true)} className="inline-flex items-center gap-2 rounded-2xl border-2 border-red-700 text-red-700 dark:border-red-400 dark:text-red-300 px-5 py-3 font-black">
                  <XCircle size={16} /> {t.cancelBtn}
                </button>
              )}
            </section>
          ) : null}

          {!info.canCancel && !info.canTransfer ? <p className="text-sm font-bold text-stone-600 dark:text-stone-300">{t.nothingAllowed}</p> : null}
        </div>
      ) : null}
      {error ? <div role="alert" className="mt-4 rounded-2xl border border-red-300 dark:border-red-700 bg-red-50 dark:bg-red-950/40 p-4 text-sm font-bold text-red-800 dark:text-red-200">{error}</div> : null}
    </main>
  );
}
