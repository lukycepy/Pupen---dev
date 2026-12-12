'use client';

import React, { useState } from 'react';
import { Loader2, Send } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import PrivacyNotice from '@/app/components/PrivacyNotice';

export default function PartnerInquiryForm({ lang }: { lang: 'cs' | 'en' }) {
  const t = useDictionary().partnersPage;
  const [form, setForm] = useState({ name: '', email: '', organization: '', phone: '', message: '', website: '' });
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<'' | 'sent' | 'error' | 'rate'>('');
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const input = 'w-full rounded-2xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 px-4 py-3 font-medium placeholder:text-stone-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setState('');
    try {
      const r = await fetch('/api/partners/inquiry', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...form, lang }) });
      if (r.status === 429) setState('rate');
      else if (!r.ok) setState('error');
      else {
        setState('sent');
        setForm({ name: '', email: '', organization: '', phone: '', message: '', website: '' });
      }
    } catch {
      setState('error');
    } finally {
      setBusy(false);
    }
  };

  if (state === 'sent') {
    return <div role="status" className="mt-6 rounded-2xl border-2 border-green-600 bg-green-50 dark:bg-green-950/40 p-5 font-bold text-green-900 dark:text-green-100">{t.sent}</div>;
  }

  return (
    <form onSubmit={submit} className="mt-6 grid gap-3 sm:grid-cols-2">
      <label className="text-xs font-bold text-stone-700 dark:text-stone-200">{t.name}
        <input required minLength={2} maxLength={120} className={`${input} mt-1`} value={form.name} onChange={set('name')} autoComplete="name" />
      </label>
      <label className="text-xs font-bold text-stone-700 dark:text-stone-200">{t.email}
        <input required type="email" maxLength={160} className={`${input} mt-1`} value={form.email} onChange={set('email')} autoComplete="email" />
      </label>
      <label className="text-xs font-bold text-stone-700 dark:text-stone-200">{t.organization}
        <input maxLength={160} className={`${input} mt-1`} value={form.organization} onChange={set('organization')} autoComplete="organization" />
      </label>
      <label className="text-xs font-bold text-stone-700 dark:text-stone-200">{t.phone}
        <input maxLength={40} className={`${input} mt-1`} value={form.phone} onChange={set('phone')} autoComplete="tel" />
      </label>
      <label className="sm:col-span-2 text-xs font-bold text-stone-700 dark:text-stone-200">{t.message}
        <textarea required minLength={10} maxLength={3000} rows={5} className={`${input} mt-1 resize-y`} value={form.message} onChange={set('message')} />
      </label>
      {/* Honeypot: lidé pole nevidí, roboti ho vyplní. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label>Website<input tabIndex={-1} autoComplete="off" value={form.website} onChange={set('website')} /></label>
      </div>
      <PrivacyNotice lang={lang} className="sm:col-span-2" />
      <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
        <button type="submit" disabled={busy} className="inline-flex items-center gap-2 rounded-2xl bg-green-700 text-white px-5 py-3 font-black disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-400">
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />} {t.submit}
        </button>
        <span className="text-xs text-stone-500 dark:text-stone-400">{t.privacy}</span>
      </div>
      {state === 'error' || state === 'rate' ? (
        <div role="alert" className="sm:col-span-2 rounded-2xl border border-red-300 dark:border-red-700 bg-red-50 dark:bg-red-950/40 p-4 text-sm font-bold text-red-800 dark:text-red-200">
          {state === 'rate' ? t.rateLimited : t.error}
        </div>
      ) : null}
    </form>
  );
}
