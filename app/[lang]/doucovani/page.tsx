'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';

type Offer = { id: string; kind: 'offer' | 'request'; subject: string; faculty: string | null; price_czk: number | null; price_note: string | null; author_name: string; contact: string; description: string | null };

const input = 'w-full bg-stone-50 border border-stone-200 rounded-xl px-3 py-2 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-green-500';
const EMPTY = { kind: 'offer', subject: '', faculty: '', price_czk: '', price_note: '', author_name: '', contact: '', description: '', hp: '' };

export default function DoucovaniPage() {
  const lang = ((useParams()?.lang as string) || 'cs') === 'en' ? 'en' : 'cs';
  const tx = (cs: string, en: string) => (lang === 'en' ? en : cs);
  const [rows, setRows] = useState<Offer[]>([]);
  const [kind, setKind] = useState<'all' | 'offer' | 'request'>('all');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    fetch('/api/tutoring').then((r) => r.json()).then((d) => setRows(d.rows || [])).catch(() => setRows([]));
  }, []);
  useEffect(load, [load]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch('/api/tutoring', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Error');
      setMsg(tx('Díky! Inzerát se zobrazí po schválení moderátorem.', 'Thanks! Your listing will appear after moderation.'));
      setForm(EMPTY);
      setOpen(false);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Error');
    } finally {
      setBusy(false);
    }
  };

  const shown = rows.filter((r) => (kind === 'all' || r.kind === kind) && (!q || `${r.subject} ${r.faculty || ''}`.toLowerCase().includes(q.toLowerCase())));
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value });

  return (
    <div className="min-h-screen bg-stone-50 py-24 px-6">
      <div className="max-w-4xl mx-auto space-y-8">
        <div className="text-center space-y-3">
          <h1 className="text-5xl font-black text-stone-900 uppercase tracking-tighter">{tx('Doučování', 'Tutoring')}</h1>
          <p className="text-lg text-stone-500 font-medium">{tx('Studenti studentům: nabídni nebo sežeň pomoc s předmětem.', 'Students for students: offer or find help with a subject.')}</p>
          <button onClick={() => setOpen(!open)} className="rounded-2xl bg-green-600 text-white px-5 py-3 text-xs font-black uppercase tracking-widest hover:bg-green-700">{tx('Přidat inzerát', 'Add listing')}</button>
        </div>
        {msg ? <div className="bg-white border rounded-2xl p-4 text-sm font-bold text-center text-stone-700">{msg}</div> : null}
        {open ? (
          <form onSubmit={submit} className="bg-white border rounded-3xl p-6 shadow-sm grid gap-3 md:grid-cols-2">
            <select className={input} value={form.kind} onChange={set('kind')}>
              <option value="offer">{tx('Nabízím doučování', 'I offer tutoring')}</option>
              <option value="request">{tx('Hledám doučování', 'I am looking for tutoring')}</option>
            </select>
            <input className={input} required placeholder={tx('Předmět', 'Subject')} value={form.subject} onChange={set('subject')} maxLength={120} />
            <input className={input} placeholder={tx('Fakulta (např. PEF, TF)', 'Faculty (e.g. PEF, TF)')} value={form.faculty} onChange={set('faculty')} maxLength={60} />
            <div className="grid grid-cols-2 gap-3">
              <input className={input} type="number" min={0} placeholder={tx('Cena Kč/h', 'Price CZK/h')} value={form.price_czk} onChange={set('price_czk')} />
              <input className={input} placeholder={tx('nebo „dohodou“', 'or "negotiable"')} value={form.price_note} onChange={set('price_note')} maxLength={80} />
            </div>
            <input className={input} required placeholder={tx('Jméno', 'Name')} value={form.author_name} onChange={set('author_name')} maxLength={80} />
            <input className={input} required placeholder={tx('Kontakt (e-mail / telefon)', 'Contact (email / phone)')} value={form.contact} onChange={set('contact')} maxLength={160} />
            <textarea className={`${input} md:col-span-2`} placeholder={tx('Popis', 'Description')} value={form.description} onChange={set('description')} maxLength={1000} />
            <input className="hidden" tabIndex={-1} autoComplete="off" value={form.hp} onChange={set('hp')} aria-hidden />
            <div className="md:col-span-2 flex justify-end">
              <button disabled={busy} className="rounded-2xl bg-green-600 text-white px-5 py-3 text-xs font-black uppercase tracking-widest hover:bg-green-700 disabled:opacity-50">{tx('Odeslat ke schválení', 'Submit for review')}</button>
            </div>
          </form>
        ) : null}
        <div className="flex flex-wrap gap-2 items-center">
          {(['all', 'offer', 'request'] as const).map((k) => (
            <button key={k} onClick={() => setKind(k)} className={`rounded-xl px-4 py-2 text-xs font-black uppercase tracking-widest border ${kind === k ? 'bg-green-600 text-white border-green-600' : 'bg-white text-stone-600'}`}>
              {k === 'all' ? tx('Vše', 'All') : k === 'offer' ? tx('Nabídky', 'Offers') : tx('Poptávky', 'Requests')}
            </button>
          ))}
          <input className={`${input} max-w-xs`} placeholder={tx('Hledat předmět…', 'Search subject…')} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <ul className="space-y-3">
          {shown.map((r) => (
            <li key={r.id} className="bg-white border rounded-2xl p-5 shadow-sm">
              <div className="flex items-center justify-between gap-3">
                <div className="font-black text-stone-900 text-lg">{r.subject}</div>
                <span className={`text-[10px] font-black uppercase tracking-widest px-2 py-1 rounded ${r.kind === 'offer' ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700'}`}>{r.kind === 'offer' ? tx('nabídka', 'offer') : tx('poptávka', 'request')}</span>
              </div>
              <div className="text-sm text-stone-500 font-medium">{r.author_name}{r.faculty ? ` · ${r.faculty}` : ''} · {r.price_czk != null ? `${r.price_czk} Kč/h` : r.price_note || tx('dohodou', 'negotiable')}</div>
              {r.description ? <p className="text-stone-700 mt-2">{r.description}</p> : null}
              <div className="text-sm font-bold text-green-700 mt-2">{r.contact}</div>
            </li>
          ))}
          {!shown.length ? <li className="text-center text-stone-500 py-8">{tx('Zatím tu nic není.', 'Nothing here yet.')}</li> : null}
        </ul>
      </div>
    </div>
  );
}
