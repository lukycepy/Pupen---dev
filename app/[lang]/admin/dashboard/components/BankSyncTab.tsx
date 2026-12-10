'use client';

import React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Landmark, Loader2, RefreshCcw, Link2 } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authJson } from '@/lib/http/auth-fetch';
import AdminModuleHeader from './ui/AdminModuleHeader';
import AdminPanel from './ui/AdminPanel';

type Run = { id: string; provider: string; status: string; started_at: string; finished_at: string | null; fetched_count: number; upserted_count: number; skipped_count: number; error: string | null; meta: Record<string, any> };
type Imp = { id: string; created_at: string; from_address: string | null; subject: string | null; parser: string | null; status: string; amount: number | null; vs: string | null; error: string | null };
type Tx = { id: string; provider: string; booked_at: string; amount: number; currency: string; vs: string | null; counterparty_name: string | null; counterparty_iban: string | null; message: string | null; paired: boolean };
type Data = { imap: { enabled: boolean; folder: string; senders: string[]; lookbackDays: number }; runs: Run[]; imports: Imp[]; transactions: Tx[] };

const STATUS_CLS: Record<string, string> = {
  success: 'bg-green-100 text-green-800',
  imported: 'bg-green-100 text-green-800',
  running: 'bg-blue-100 text-blue-800',
  duplicate: 'bg-stone-100 text-stone-600',
  ignored: 'bg-stone-100 text-stone-600',
  unparsed: 'bg-amber-100 text-amber-800',
  error: 'bg-red-100 text-red-800',
};

export default function BankSyncTab({ lang, readOnly }: { lang: string; readOnly?: boolean }) {
  const dict = useDictionary();
  const t = dict.adminBankSync;
  const { showToast } = useToast();
  const qc = useQueryClient();
  const locale = lang === 'en' ? 'en-US' : 'cs-CZ';

  const q = useQuery({ queryKey: ['admin_bank_sync'], queryFn: () => authJson<Data>('/api/admin/bank-sync'), refetchInterval: 30_000 });

  const run = useMutation({
    mutationFn: (action: 'sync' | 'match') => authJson<any>('/api/admin/bank-sync', { method: 'POST', json: { action } }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['admin_bank_sync'] });
      if (res.action === 'match') {
        showToast(`${t.matchDone}: ${res.matching?.matched ?? 0}`, res.matching?.ok ? 'success' : 'error');
      } else if (res.skipped) {
        showToast(t[`skipped_${res.skipped}` as keyof typeof t] as string || res.skipped, 'error');
      } else {
        showToast(`${t.syncDone}: ${res.imported ?? 0} / ${t.matched}: ${res.matching?.matched ?? 0}`, res.ok ? 'success' : 'error');
      }
    },
    onError: (e: Error) => showToast(e.message, 'error'),
  });

  const money = (v: number) => new Intl.NumberFormat(locale, { style: 'currency', currency: 'CZK' }).format(Number(v || 0));
  const dt = (v: string | null) => (v ? new Date(v).toLocaleString(locale) : '—');
  const data = q.data;

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <AdminModuleHeader
        title={t.title}
        description={t.description}
        actions={
          !readOnly ? (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => run.mutate('sync')}
                disabled={run.isPending}
                className="inline-flex items-center gap-2 rounded-xl px-4 py-3 text-[10px] font-black uppercase tracking-widest bg-green-600 text-white hover:bg-green-700 disabled:opacity-50"
              >
                {run.isPending ? <Loader2 size={14} className="animate-spin" /> : <RefreshCcw size={14} />}
                {t.syncNow}
              </button>
              <button
                type="button"
                onClick={() => run.mutate('match')}
                disabled={run.isPending}
                className="inline-flex items-center gap-2 rounded-xl px-4 py-3 text-[10px] font-black uppercase tracking-widest border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-50"
              >
                <Link2 size={14} />
                {t.matchNow}
              </button>
            </div>
          ) : null
        }
      />

      {q.isLoading ? (
        <div className="py-16 flex justify-center"><Loader2 className="animate-spin text-stone-300" /></div>
      ) : q.error ? (
        <AdminPanel className="p-6 text-sm font-bold text-red-600">{(q.error as Error).message}</AdminPanel>
      ) : data ? (
        <>
          <AdminPanel className="p-6">
            <div className="flex items-center gap-2 font-black text-stone-900"><Landmark size={18} className="text-green-600" />{t.imapStatus}</div>
            <div className="mt-2 text-sm text-stone-600 font-medium">
              {data.imap.enabled ? t.imapOn : t.imapOff} · {t.folder}: <b>{data.imap.folder}</b> · {t.senders}: <b>{data.imap.senders.join(', ') || '—'}</b> · {t.lookback}: <b>{data.imap.lookbackDays}</b>
            </div>
            <div className="mt-1 text-xs text-stone-400">{t.cronHint}</div>
          </AdminPanel>

          <AdminPanel className="p-6 overflow-x-auto">
            <div className="font-black text-stone-900 mb-3">{t.runs}</div>
            <table className="w-full text-sm">
              <thead><tr className="text-left text-[10px] uppercase tracking-widest text-stone-400"><th className="py-2">{t.started}</th><th>{t.source}</th><th>{t.status}</th><th>{t.fetched}</th><th>{t.imported}</th><th>{t.skipped}</th><th>{t.error}</th></tr></thead>
              <tbody>
                {data.runs.map((r) => (
                  <tr key={r.id} className="border-t border-stone-100">
                    <td className="py-2 font-bold text-stone-700">{dt(r.started_at)}</td>
                    <td>{r.provider}{r.meta?.trigger ? ` (${r.meta.trigger})` : ''}</td>
                    <td><span className={`px-2 py-1 rounded-lg text-[10px] font-black uppercase ${STATUS_CLS[r.status] || 'bg-stone-100'}`}>{r.status}</span></td>
                    <td>{r.fetched_count}</td>
                    <td>{r.upserted_count}</td>
                    <td>{r.skipped_count}</td>
                    <td className="text-xs text-red-600 max-w-[280px] truncate" title={r.error || ''}>{r.error || ''}</td>
                  </tr>
                ))}
                {!data.runs.length ? <tr><td colSpan={7} className="py-6 text-center text-stone-400 text-xs font-bold uppercase">{t.empty}</td></tr> : null}
              </tbody>
            </table>
          </AdminPanel>

          <AdminPanel className="p-6 overflow-x-auto">
            <div className="font-black text-stone-900 mb-3">{t.imports}</div>
            <table className="w-full text-sm">
              <thead><tr className="text-left text-[10px] uppercase tracking-widest text-stone-400"><th className="py-2">{t.received}</th><th>{t.sender}</th><th>{t.subject}</th><th>{t.status}</th><th>{t.amount}</th><th>VS</th><th>{t.note}</th></tr></thead>
              <tbody>
                {data.imports.map((r) => (
                  <tr key={r.id} className="border-t border-stone-100">
                    <td className="py-2 font-bold text-stone-700">{dt(r.created_at)}</td>
                    <td className="text-xs">{r.from_address}</td>
                    <td className="text-xs max-w-[240px] truncate" title={r.subject || ''}>{r.subject}</td>
                    <td><span className={`px-2 py-1 rounded-lg text-[10px] font-black uppercase ${STATUS_CLS[r.status] || 'bg-stone-100'}`}>{r.status}</span></td>
                    <td>{r.amount != null ? money(r.amount) : ''}</td>
                    <td>{r.vs || ''}</td>
                    <td className="text-xs text-stone-500">{r.error || r.parser || ''}</td>
                  </tr>
                ))}
                {!data.imports.length ? <tr><td colSpan={7} className="py-6 text-center text-stone-400 text-xs font-bold uppercase">{t.empty}</td></tr> : null}
              </tbody>
            </table>
          </AdminPanel>

          <AdminPanel className="p-6 overflow-x-auto">
            <div className="font-black text-stone-900 mb-3">{t.transactions}</div>
            <table className="w-full text-sm">
              <thead><tr className="text-left text-[10px] uppercase tracking-widest text-stone-400"><th className="py-2">{t.booked}</th><th>{t.source}</th><th>{t.amount}</th><th>VS</th><th>{t.counterparty}</th><th>{t.message}</th><th>{t.paired}</th></tr></thead>
              <tbody>
                {data.transactions.map((r) => (
                  <tr key={r.id} className="border-t border-stone-100">
                    <td className="py-2 font-bold text-stone-700">{dt(r.booked_at)}</td>
                    <td className="text-xs">{r.provider}</td>
                    <td className="font-black">{money(r.amount)}</td>
                    <td>{r.vs || ''}</td>
                    <td className="text-xs">{[r.counterparty_name, r.counterparty_iban].filter(Boolean).join(' · ')}</td>
                    <td className="text-xs max-w-[220px] truncate" title={r.message || ''}>{r.message}</td>
                    <td>{r.paired ? <span className="px-2 py-1 rounded-lg text-[10px] font-black uppercase bg-green-100 text-green-800">{t.yes}</span> : <span className="text-xs text-stone-400">{t.no}</span>}</td>
                  </tr>
                ))}
                {!data.transactions.length ? <tr><td colSpan={7} className="py-6 text-center text-stone-400 text-xs font-bold uppercase">{t.empty}</td></tr> : null}
              </tbody>
            </table>
          </AdminPanel>
        </>
      ) : null}
    </div>
  );
}
