'use client';

import React, { useState } from 'react';
import { Lock, Mail, MessageSquare, ShieldCheck, Send, UserPlus } from 'lucide-react';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';

type Msg = { id: string; sender: 'reporter' | 'handler'; kind: 'text' | 'info_request' | 'info_response'; body: { text?: string; prompt?: string; fields?: { name?: string; contact?: string; details?: string } }; created_at: string };
type Thread = { report: { subject: string; body: string; status: string; category: string; created_at: string }; messages: Msg[]; pendingInfo: boolean };

const CATEGORIES = ['harassment', 'discrimination', 'safety', 'study', 'association', 'other'] as const;
const input = 'w-full rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-green-500 dark:border-white/20 dark:bg-black';
const btn = 'inline-flex items-center justify-center gap-2 rounded-xl bg-green-700 px-4 py-2.5 text-xs font-black uppercase tracking-widest text-white transition hover:bg-green-800 disabled:opacity-50';

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store', credentials: 'omit' });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(String(json?.error || res.status));
  return json as T;
}

export default function AnonTrustBoxClient() {
  const lang = useLang();
  const t = (useDictionary() as unknown as { anonTrustBox: Record<string, string> }).anonTrustBox;
  const [mode, setMode] = useState<'new' | 'return'>('new');
  const [step, setStep] = useState<'email' | 'report' | 'done'>('email');
  const [email, setEmail] = useState('');
  const [token, setToken] = useState('');
  const [code, setCode] = useState('');
  const [category, setCategory] = useState<string>('other');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [secret, setSecret] = useState('');
  const [mailed, setMailed] = useState(true);
  const [thread, setThread] = useState<Thread | null>(null);
  const [reply, setReply] = useState('');
  const [info, setInfo] = useState({ name: '', contact: '', details: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const err = (e: unknown) => {
    const c = e instanceof Error ? e.message : 'ERROR';
    setError(t[`err_${c}`] || t.err_ERROR);
  };
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      err(e);
    } finally {
      setBusy(false);
    }
  };

  const loadThread = (action?: 'message' | 'info') =>
    run(async () => {
      const r = await post<Thread>('/api/trustbox/anon/thread', {
        secret,
        action: action || 'read',
        ...(action === 'message' ? { text: reply } : {}),
        ...(action === 'info' ? { fields: info } : {}),
      });
      setThread(r);
      if (action === 'message') setReply('');
      if (action === 'info') setInfo({ name: '', contact: '', details: '' });
    });

  const statusLabel = (s: string) => t[`status_${s}`] || s;

  return (
    <main className="mx-auto max-w-3xl px-4 py-16">
      <div className="mb-8 space-y-3">
        <div className="inline-flex items-center gap-2 rounded-full bg-green-100 px-3 py-1 text-[10px] font-black uppercase tracking-widest text-green-800"><ShieldCheck size={14} /> {t.badge}</div>
        <h1 className="text-3xl font-black tracking-tight">{t.title}</h1>
        <p className="text-stone-600 dark:text-stone-300">{t.intro}</p>
        <ul className="space-y-1 text-sm text-stone-600 dark:text-stone-300">
          <li>• {t.promise1}</li>
          <li>• {t.promise2}</li>
          <li>• {t.promise3}</li>
        </ul>
      </div>

      <div className="mb-6 flex gap-2">
        <button type="button" className={`rounded-xl px-4 py-2 text-xs font-black uppercase tracking-widest ${mode === 'new' ? 'bg-stone-900 text-white' : 'border border-stone-200'}`} onClick={() => { setMode('new'); setError(''); }}>{t.tabNew}</button>
        <button type="button" className={`rounded-xl px-4 py-2 text-xs font-black uppercase tracking-widest ${mode === 'return' ? 'bg-stone-900 text-white' : 'border border-stone-200'}`} onClick={() => { setMode('return'); setError(''); }}>{t.tabReturn}</button>
      </div>

      {error ? <p role="alert" className="mb-4 rounded-xl bg-red-50 p-3 text-sm font-bold text-red-700">{error}</p> : null}

      {mode === 'new' && step === 'email' ? (
        <section className="space-y-3 rounded-3xl border border-stone-200 p-6">
          <h2 className="flex items-center gap-2 font-black"><Mail size={16} /> {t.stepEmail}</h2>
          <p className="text-sm text-stone-500">{t.emailHint}</p>
          <input className={input} type="email" autoComplete="off" placeholder="jmeno@studenti.czu.cz" value={email} onChange={(e) => setEmail(e.target.value)} />
          <button type="button" className={btn} disabled={busy || !email} onClick={() => run(async () => {
            const r = await post<{ token: string }>('/api/trustbox/anon/request', { email, lang });
            setToken(r.token);
            setEmail('');
            setStep('report');
          })}>{t.sendCode}</button>
        </section>
      ) : null}

      {mode === 'new' && step === 'report' ? (
        <section className="space-y-3 rounded-3xl border border-stone-200 p-6">
          <h2 className="flex items-center gap-2 font-black"><Lock size={16} /> {t.stepReport}</h2>
          <p className="text-sm text-stone-500">{t.codeHint}</p>
          <input className={input} inputMode="numeric" maxLength={6} placeholder="123456" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          <select className={input} value={category} onChange={(e) => setCategory(e.target.value)}>
            {CATEGORIES.map((c) => <option key={c} value={c}>{t[`cat_${c}`] || c}</option>)}
          </select>
          <input className={input} maxLength={200} placeholder={t.subject} value={subject} onChange={(e) => setSubject(e.target.value)} />
          <textarea className={`${input} min-h-[180px]`} maxLength={10000} placeholder={t.body} value={body} onChange={(e) => setBody(e.target.value)} />
          <button type="button" className={btn} disabled={busy || code.length !== 6 || subject.length < 3 || body.length < 10} onClick={() => run(async () => {
            const r = await post<{ secret: string; mailed: boolean }>('/api/trustbox/anon/submit', { token, code, category, subject, body, lang });
            setSecret(r.secret);
            setMailed(r.mailed);
            setToken('');
            setCode('');
            setSubject('');
            setBody('');
            setStep('done');
          })}><Send size={14} /> {t.submit}</button>
        </section>
      ) : null}

      {mode === 'new' && step === 'done' ? (
        <section className="space-y-3 rounded-3xl border border-green-200 bg-green-50 p-6 dark:bg-green-950/30">
          <h2 className="font-black">{t.doneTitle}</h2>
          <p className="text-sm">{t.doneSecret}</p>
          <code className="block select-all rounded-xl bg-white p-4 text-center text-xl font-black tracking-widest dark:bg-black">{secret}</code>
          <p className="text-xs text-stone-600">{mailed ? t.doneMailed : t.doneNotMailed}</p>
          <button type="button" className={btn} onClick={() => { setMode('return'); void loadThread(); }}><MessageSquare size={14} /> {t.openChat}</button>
        </section>
      ) : null}

      {mode === 'return' ? (
        <section className="space-y-4 rounded-3xl border border-stone-200 p-6">
          {!thread ? (
            <>
              <h2 className="flex items-center gap-2 font-black"><Lock size={16} /> {t.returnTitle}</h2>
              <input className={input} autoComplete="off" placeholder="XXXX-XXXX-XXXX-XXXX" value={secret} onChange={(e) => setSecret(e.target.value.toUpperCase())} />
              <button type="button" className={btn} disabled={busy || secret.replace(/[^A-Z0-9]/g, '').length !== 16} onClick={() => void loadThread()}>{t.openChat}</button>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-black">{thread.report.subject}</h2>
                <span className="rounded-full bg-stone-100 px-3 py-1 text-[10px] font-black uppercase tracking-widest dark:bg-stone-800">{statusLabel(thread.report.status)}</span>
              </div>
              <p className="whitespace-pre-line rounded-2xl bg-stone-50 p-4 text-sm dark:bg-stone-900">{thread.report.body}</p>
              <div className="space-y-2">
                {thread.messages.map((m) => (
                  <div key={m.id} className={`max-w-[85%] rounded-2xl p-3 text-sm ${m.sender === 'reporter' ? 'ml-auto bg-green-100 dark:bg-green-900/40' : 'bg-stone-100 dark:bg-stone-800'}`}>
                    <div className="mb-1 text-[10px] font-black uppercase tracking-widest text-stone-500">{m.sender === 'reporter' ? t.you : t.handler} · {new Date(m.created_at).toLocaleString(lang === 'en' ? 'en-GB' : 'cs-CZ')}</div>
                    {m.kind === 'info_request' ? <p className="font-bold">{t.infoRequested}{m.body.prompt ? `: ${m.body.prompt}` : ''}</p> : null}
                    {m.kind === 'info_response' ? (
                      <p className="whitespace-pre-line">{[m.body.fields?.name && `${t.infoName}: ${m.body.fields.name}`, m.body.fields?.contact && `${t.infoContact}: ${m.body.fields.contact}`, m.body.fields?.details && `${t.infoDetails}: ${m.body.fields.details}`].filter(Boolean).join('\n')}</p>
                    ) : null}
                    {m.kind === 'text' ? <p className="whitespace-pre-line">{m.body.text}</p> : null}
                  </div>
                ))}
              </div>
              {thread.pendingInfo ? (
                <div className="space-y-2 rounded-2xl border border-amber-200 bg-amber-50 p-4 dark:bg-amber-950/30">
                  <h3 className="flex items-center gap-2 text-sm font-black"><UserPlus size={14} /> {t.infoFormTitle}</h3>
                  <p className="text-xs text-stone-600">{t.infoFormHint}</p>
                  <input className={input} maxLength={120} placeholder={t.infoName} value={info.name} onChange={(e) => setInfo({ ...info, name: e.target.value })} />
                  <input className={input} maxLength={200} placeholder={t.infoContact} value={info.contact} onChange={(e) => setInfo({ ...info, contact: e.target.value })} />
                  <textarea className={input} maxLength={4000} placeholder={t.infoDetails} value={info.details} onChange={(e) => setInfo({ ...info, details: e.target.value })} />
                  <button type="button" className={btn} disabled={busy || (!info.name && !info.contact && !info.details)} onClick={() => void loadThread('info')}>{t.infoSend}</button>
                </div>
              ) : null}
              {thread.report.status !== 'closed' ? (
                <div className="flex gap-2">
                  <textarea className={`${input} min-h-[60px]`} maxLength={5000} placeholder={t.replyPlaceholder} value={reply} onChange={(e) => setReply(e.target.value)} />
                  <button type="button" className={btn} disabled={busy || !reply.trim()} onClick={() => void loadThread('message')}><Send size={14} /></button>
                </div>
              ) : <p className="text-sm text-stone-500">{t.closedNote}</p>}
              <button type="button" className="text-xs font-bold text-stone-500 underline" onClick={() => { setThread(null); setSecret(''); }}>{t.leave}</button>
            </>
          )}
        </section>
      ) : null}
    </main>
  );
}
