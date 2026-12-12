'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Lock, Send, UserPlus } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authJson } from '@/lib/http/auth-fetch';
import AdminModuleHeader from './ui/AdminModuleHeader';
import AdminPanel from './ui/AdminPanel';

type ListItem = { id: string; category: string; status: string; subject: string; created_at: string; pastSla: boolean; unread: boolean };
type Msg = { id: string; sender: 'reporter' | 'handler'; kind: 'text' | 'info_request' | 'info_response'; body: { text?: string; prompt?: string; fields?: { name?: string; contact?: string; details?: string } }; created_at: string };
type Thread = { report: ListItem & { body: string }; messages: Msg[] };

const STATUSES = ['new', 'in_progress', 'waiting', 'resolved', 'closed'] as const;

/** Anonymní schránka důvěry – jen pro pověřené osoby (trust_box_handler). Obsah se dešifruje na serveru. */
export default function AnonTrustBoxTab({ lang }: { lang: string }) {
  const t = (useDictionary() as unknown as { anonTrustBoxAdmin: Record<string, string>; anonTrustBox: Record<string, string> });
  const a = t.anonTrustBoxAdmin;
  const pub = t.anonTrustBox;
  const { showToast } = useToast();
  const qc = useQueryClient();
  const [openId, setOpenId] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const list = useQuery({ queryKey: ['admin_tb_anon'], queryFn: () => authJson<{ reports: ListItem[] }>('/api/admin/trustbox-anon'), retry: false });
  const thread = useQuery({ queryKey: ['admin_tb_anon', openId], enabled: !!openId, queryFn: () => authJson<Thread>(`/api/admin/trustbox-anon/${openId}`) });
  const locale = lang === 'en' ? 'en-GB' : 'cs-CZ';

  const send = async (json: Record<string, unknown>) => {
    if (!openId) return;
    setBusy(true);
    try {
      await authJson(`/api/admin/trustbox-anon/${openId}`, { method: 'POST', json });
      setText('');
      await qc.invalidateQueries({ queryKey: ['admin_tb_anon'] });
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Error', 'error');
    } finally {
      setBusy(false);
    }
  };

  const errCode = list.error instanceof Error ? list.error.message : '';
  if (errCode) {
    return (
      <div className="space-y-6">
        <AdminModuleHeader title={a.title} description={a.description} />
        <AdminPanel className="p-6 text-sm font-bold text-stone-600">{errCode === 'TRUSTBOX_NOT_CONFIGURED' ? a.notConfigured : a.noAccess}</AdminPanel>
      </div>
    );
  }

  const th = thread.data;
  return (
    <div className="space-y-6">
      <AdminModuleHeader title={a.title} description={a.description} />
      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        <AdminPanel className="max-h-[70vh] divide-y divide-stone-100 overflow-y-auto p-2">
          {(list.data?.reports || []).map((r) => (
            <button key={r.id} type="button" onClick={() => setOpenId(r.id)} className={`block w-full rounded-xl p-3 text-left text-sm ${openId === r.id ? 'bg-green-50' : 'hover:bg-stone-50'}`}>
              <div className="flex items-center gap-2 font-bold">
                {r.unread ? <span className="h-2 w-2 rounded-full bg-green-600" /> : null}
                <span className="truncate">{r.subject || '—'}</span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-[10px] font-black uppercase tracking-widest text-stone-500">
                <span>{pub[`status_${r.status}`] || r.status}</span>
                <span>{pub[`cat_${r.category}`] || r.category}</span>
                <span>{new Date(r.created_at).toLocaleDateString(locale)}</span>
                {r.pastSla ? <span className="inline-flex items-center gap-1 text-red-600"><AlertTriangle size={10} /> SLA 48 h</span> : null}
              </div>
            </button>
          ))}
          {!list.data?.reports?.length && !list.isLoading ? <p className="p-4 text-center text-xs text-stone-400">{a.empty}</p> : null}
        </AdminPanel>

        <AdminPanel className="space-y-4 p-6">
          {!th ? <p className="text-sm text-stone-400"><Lock size={14} className="mr-1 inline" /> {a.pick}</p> : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-lg font-black">{th.report.subject}</h3>
                <select className="rounded-xl border border-stone-200 px-3 py-2 text-xs font-bold" value={th.report.status} disabled={busy} onChange={(e) => void send({ status: e.target.value })}>
                  {STATUSES.map((s) => <option key={s} value={s}>{pub[`status_${s}`] || s}</option>)}
                </select>
              </div>
              <p className="whitespace-pre-line rounded-2xl bg-stone-50 p-4 text-sm">{th.report.body}</p>
              <div className="space-y-2">
                {th.messages.map((m) => (
                  <div key={m.id} className={`max-w-[85%] rounded-2xl p-3 text-sm ${m.sender === 'handler' ? 'ml-auto bg-green-100' : 'bg-stone-100'}`}>
                    <div className="mb-1 text-[10px] font-black uppercase tracking-widest text-stone-500">{m.sender === 'handler' ? a.you : a.reporter} · {new Date(m.created_at).toLocaleString(locale)}</div>
                    {m.kind === 'info_request' ? <p className="font-bold">{a.infoRequestSent}{m.body.prompt ? `: ${m.body.prompt}` : ''}</p> : null}
                    {m.kind === 'info_response' ? <p className="whitespace-pre-line font-bold">{[m.body.fields?.name && `${pub.infoName}: ${m.body.fields.name}`, m.body.fields?.contact && `${pub.infoContact}: ${m.body.fields.contact}`, m.body.fields?.details && `${pub.infoDetails}: ${m.body.fields.details}`].filter(Boolean).join('\n')}</p> : null}
                    {m.kind === 'text' ? <p className="whitespace-pre-line">{m.body.text}</p> : null}
                  </div>
                ))}
              </div>
              <textarea className="min-h-[80px] w-full rounded-xl border border-stone-200 p-3 text-sm" maxLength={5000} placeholder={a.replyPlaceholder} value={text} onChange={(e) => setText(e.target.value)} />
              <div className="flex flex-wrap gap-2">
                <button type="button" className="inline-flex items-center gap-1.5 rounded-xl bg-green-700 px-4 py-2 text-[10px] font-black uppercase tracking-widest text-white disabled:opacity-50" disabled={busy || !text.trim()} onClick={() => void send({ text })}><Send size={12} /> {a.send}</button>
                <button type="button" className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-[10px] font-black uppercase tracking-widest text-amber-800 disabled:opacity-50" disabled={busy} onClick={() => void send({ requestInfo: true, text })}><UserPlus size={12} /> {a.requestInfo}</button>
              </div>
              <p className="text-xs text-stone-500">{a.requestInfoHint}</p>
            </>
          )}
        </AdminPanel>
      </div>
    </div>
  );
}
