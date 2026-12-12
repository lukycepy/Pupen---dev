'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useDictionary } from '@/app/context/DictionaryContext';

type Mentor = { id: string; name: string; program: string; study_year: number; bio: string | null; free: number };
type Role = 'mentee' | 'mentor';

const inp = 'w-full rounded-xl border border-stone-300 bg-white px-4 py-3 text-base font-medium outline-none focus:ring-2 focus:ring-green-500';
const EMPTY = { name: '', email: '', program: '', study_year: 2, max_mentees: 3, bio: '', contact: '', help_with: '', website: '' };

export default function MentoringClient({ defaultRole }: { defaultRole: Role }) {
  const t = useDictionary().mentoring;
  const [mentors, setMentors] = useState<Mentor[] | null>(null);
  const [role, setRole] = useState<Role>(defaultRole);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    fetch('/api/mentoring', { cache: 'no-store' }).then((r) => r.json()).then((d) => setMentors(d.mentors || [])).catch(() => setMentors([]));
  }, []);
  const byProgram = useMemo(() => {
    const m = new Map<string, Mentor[]>();
    for (const x of mentors || []) m.set(x.program, [...(m.get(x.program) || []), x]);
    return [...m.entries()];
  }, [mentors]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch('/api/mentoring', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role, ...form }) });
      const d = await r.json().catch(() => ({}));
      if (r.ok) {
        setForm(EMPTY);
        setMsg({ ok: true, text: role === 'mentor' ? t.sentMentor : t.sentMentee });
      } else setMsg({ ok: false, text: r.status === 429 ? t.tooMany : d?.error === 'ALREADY_REGISTERED' ? t.already : t.error });
    } catch {
      setMsg({ ok: false, text: t.error });
    } finally {
      setBusy(false);
    }
  };
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value });

  return (
    <>
      <section className="space-y-4">
        <h2 className="text-2xl font-black text-stone-900">{t.mentorsTitle}</h2>
        {mentors === null ? <p role="status" className="text-stone-500">…</p> : null}
        {mentors && !mentors.length ? <p className="text-stone-500">{t.noMentors}</p> : null}
        {byProgram.map(([program, rows]) => (
          <div key={program} className="space-y-2">
            <h3 className="text-sm font-black uppercase tracking-widest text-green-700">{program}</h3>
            <ul className="grid gap-3 sm:grid-cols-2">
              {rows.map((m) => (
                <li key={m.id} className="rounded-2xl border bg-white p-5 shadow-sm">
                  <p className="font-black text-stone-900">{m.name} <span className="text-sm font-bold text-stone-500">· {m.study_year}. {t.year}</span></p>
                  {m.bio ? <p className="mt-1 text-sm text-stone-600">{m.bio}</p> : null}
                  <p className={`mt-2 text-xs font-black uppercase tracking-widest ${m.free ? 'text-green-700' : 'text-stone-400'}`}>{m.free ? `${t.freeSpots}: ${m.free}` : t.full}</p>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>

      <section className="rounded-3xl border bg-white p-8 shadow-sm space-y-4">
        <div role="tablist" aria-label={t.formTitle} className="flex flex-wrap gap-2">
          {(['mentee', 'mentor'] as const).map((r) => (
            <button key={r} type="button" role="tab" aria-selected={role === r} onClick={() => { setRole(r); setMsg(null); }}
              className={`rounded-2xl px-5 py-3 text-sm font-black uppercase tracking-widest ${role === r ? 'bg-green-600 text-white' : 'border-2 border-green-600 text-green-700'}`}>
              {r === 'mentee' ? t.wantMentor : t.beMentor}
            </button>
          ))}
        </div>
        <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2" role="tabpanel">
          <input className={inp} required maxLength={80} placeholder={t.name} aria-label={t.name} autoComplete="name" value={form.name} onChange={set('name')} />
          <input className={inp} required type="email" maxLength={160} placeholder={t.email} aria-label={t.email} autoComplete="email" value={form.email} onChange={set('email')} />
          <input className={`${inp} sm:col-span-2`} required maxLength={120} placeholder={t.program} aria-label={t.program} value={form.program} onChange={set('program')} />
          {role === 'mentor' ? (
            <>
              <label className="text-sm font-bold text-stone-600">{t.studyYear}<input className={inp} type="number" min={2} max={10} required value={form.study_year} onChange={set('study_year')} /></label>
              <label className="text-sm font-bold text-stone-600">{t.maxMentees}<input className={inp} type="number" min={1} max={10} required value={form.max_mentees} onChange={set('max_mentees')} /></label>
              <textarea className={`${inp} sm:col-span-2`} rows={3} maxLength={800} placeholder={t.bio} aria-label={t.bio} value={form.bio} onChange={set('bio')} />
              <input className={`${inp} sm:col-span-2`} maxLength={200} placeholder={t.contact} aria-label={t.contact} value={form.contact} onChange={set('contact')} />
            </>
          ) : (
            <textarea className={`${inp} sm:col-span-2`} rows={3} maxLength={800} placeholder={t.helpWith} aria-label={t.helpWith} value={form.help_with} onChange={set('help_with')} />
          )}
          <input type="text" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" value={form.website} onChange={set('website')} />
          <p className="text-xs text-stone-500 sm:col-span-2">{t.privacy}</p>
          <button className="rounded-2xl bg-green-600 px-6 py-3 font-black text-white hover:bg-green-700 disabled:opacity-50 sm:col-span-2" disabled={busy}>{t.submit}</button>
          {msg ? <p role="status" className={`text-sm font-bold sm:col-span-2 ${msg.ok ? 'text-green-700' : 'text-red-700'}`}>{msg.text}</p> : null}
        </form>
      </section>
    </>
  );
}
