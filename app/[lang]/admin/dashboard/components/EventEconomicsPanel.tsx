'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Loader2, Pencil, Plus, Save, Trash2, X } from 'lucide-react';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authJson } from '@/lib/http/auth-fetch';
import { buildCsv, downloadCsv, safeCsvFilename } from '@/lib/csv';
import { EVENT_EXPENSE_CATEGORIES, type EventExpenseCategory } from '@/lib/events/expenses';

type Expense = { id: string; category: EventExpenseCategory; description: string; amount_czk: number; spent_on: string; receipt_url: string | null };
type Summary = { income: number; costs: number; net: number; paidRegistrations: number; participants: number; netPerParticipant: number | null; costPerParticipant: number | null };
type Data = { event: { id: string; title: string; date: string | null }; summary: Summary; expenses: Expense[] };
type Draft = { id?: string; category: EventExpenseCategory; description: string; amount_czk: string; spent_on: string; receipt_url: string };

const input = 'w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm';
const btn = 'inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[10px] font-black uppercase tracking-widest transition disabled:opacity-50';

/** Sekce „Ekonomika“ v detailu akce: příjmy ze zaplacených RSVP, ruční náklady, bilance a CSV export. */
export default function EventEconomicsPanel({ eventId, readOnly }: { eventId: string; readOnly?: boolean }) {
  const t = useDictionary().adminEventEconomics as Record<string, string>;
  const lang = useLang();
  const locale = lang === 'en' ? 'en-GB' : 'cs-CZ';
  const { showToast } = useToast();
  const qc = useQueryClient();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const money = (n: number | null | undefined) => (n == null ? '—' : `${Number(n).toLocaleString(locale, { maximumFractionDigits: 2 })} Kč`);
  const key = ['admin_event_economics', eventId];

  const q = useQuery({ queryKey: key, queryFn: () => authJson<Data>(`/api/admin/events/economics?eventId=${encodeURIComponent(eventId)}`) });

  const call = async (payload: Record<string, unknown>, okMsg: string) => {
    setBusy(true);
    try {
      await authJson('/api/admin/events/economics', { method: 'POST', json: payload });
      showToast(okMsg, 'success');
      await qc.invalidateQueries({ queryKey: key });
      return true;
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e), 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!draft) return;
    const expense = {
      category: draft.category,
      description: draft.description,
      amount_czk: Number(String(draft.amount_czk).replace(',', '.')),
      spent_on: draft.spent_on,
      receipt_url: draft.receipt_url || null,
    };
    const ok = await call(draft.id ? { action: 'expense_update', id: draft.id, expense } : { action: 'expense_create', eventId, expense }, t.saved);
    if (ok) setDraft(null);
  };

  const remove = (id: string) => {
    if (typeof window !== 'undefined' && !window.confirm(t.deleteConfirm)) return;
    void call({ action: 'expense_delete', id }, t.deleted);
  };

  const exportCsv = () => {
    const d = q.data;
    if (!d) return;
    const s = d.summary;
    const rows = [
      [d.event.title, d.event.date ? new Date(d.event.date).toLocaleDateString(locale) : ''],
      [],
      [t.income, s.income],
      [t.paidRegistrations, s.paidRegistrations],
      [t.participants, s.participants],
      [t.costs, s.costs],
      [t.net, s.net],
      [t.perParticipant, s.netPerParticipant ?? ''],
      [],
      [t.date, t.category, t.description, t.amount, t.receipt],
      ...d.expenses.map((e) => [e.spent_on, t[`cat_${e.category}`] || e.category, e.description, Number(e.amount_czk), e.receipt_url || '']),
    ];
    downloadCsv(safeCsvFilename(`ekonomika-${d.event.title}.csv`), buildCsv(rows));
  };

  const s = q.data?.summary;
  const today = new Date().toISOString().slice(0, 10);

  return (
    <section className="mt-8 rounded-[2rem] border border-stone-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-black text-stone-900">{t.title}</h3>
          <p className="text-xs text-stone-500">{t.hint}</p>
        </div>
        <button type="button" onClick={exportCsv} disabled={!q.data} className={`${btn} border border-stone-300 text-stone-700`}>
          <Download size={14} /> {t.exportCsv}
        </button>
      </div>

      {q.isLoading ? (
        <div className="flex items-center gap-2 p-6 text-sm text-stone-500"><Loader2 className="animate-spin" size={16} /> {t.loading}</div>
      ) : q.error ? (
        <p className="mt-4 text-sm text-red-600">{q.error instanceof Error ? q.error.message : String(q.error)}</p>
      ) : s ? (
        <>
          <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              [t.income, money(s.income), `${s.paidRegistrations} × ${t.paidRegistrations.toLowerCase()}`, 'text-green-700'],
              [t.costs, money(s.costs), `${q.data!.expenses.length} ×`, 'text-red-700'],
              [t.net, money(s.net), '', s.net >= 0 ? 'text-green-700' : 'text-red-700'],
              [t.perParticipant, money(s.netPerParticipant), `${t.participants}: ${s.participants}`, 'text-stone-900'],
            ].map(([label, value, sub, color]) => (
              <div key={label} className="rounded-2xl bg-stone-50 p-4">
                <div className="text-[10px] font-black uppercase tracking-widest text-stone-500">{label}</div>
                <div className={`mt-1 text-xl font-black ${color}`}>{value}</div>
                {sub ? <div className="text-[11px] text-stone-500">{sub}</div> : null}
              </div>
            ))}
          </div>

          <div className="mt-6 flex items-center justify-between">
            <div className="text-[10px] font-black uppercase tracking-widest text-stone-500">{t.expenses}</div>
            {!readOnly && !draft && (
              <button type="button" onClick={() => setDraft({ category: 'other', description: '', amount_czk: '', spent_on: today, receipt_url: '' })} className={`${btn} bg-green-600 text-white`}>
                <Plus size={14} /> {t.addExpense}
              </button>
            )}
          </div>

          {draft && (
            <div className="mt-3 grid gap-2 rounded-2xl border border-stone-200 p-3 md:grid-cols-6">
              <select className={input} value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value as EventExpenseCategory })} aria-label={t.category}>
                {EVENT_EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{t[`cat_${c}`]}</option>)}
              </select>
              <input className={`${input} md:col-span-2`} placeholder={t.description} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
              <input className={input} inputMode="decimal" placeholder={t.amount} value={draft.amount_czk} onChange={(e) => setDraft({ ...draft, amount_czk: e.target.value })} />
              <input type="date" className={input} value={draft.spent_on} onChange={(e) => setDraft({ ...draft, spent_on: e.target.value })} aria-label={t.date} />
              <input className={input} placeholder={t.receipt} value={draft.receipt_url} onChange={(e) => setDraft({ ...draft, receipt_url: e.target.value })} />
              <div className="flex gap-2 md:col-span-6">
                <button type="button" disabled={busy || !draft.amount_czk} onClick={save} className={`${btn} bg-green-600 text-white`}><Save size={14} /> {t.save}</button>
                <button type="button" onClick={() => setDraft(null)} className={`${btn} border border-stone-300`}><X size={14} /> {t.cancel}</button>
              </div>
            </div>
          )}

          {!q.data!.expenses.length ? (
            <p className="mt-3 text-sm text-stone-500">{t.noExpenses}</p>
          ) : (
            <table className="mt-3 w-full text-sm">
              <thead>
                <tr className="text-left text-[10px] font-black uppercase tracking-widest text-stone-500">
                  <th className="p-2">{t.date}</th>
                  <th className="p-2">{t.category}</th>
                  <th className="p-2">{t.description}</th>
                  <th className="p-2 text-right">{t.amount}</th>
                  <th className="p-2" />
                </tr>
              </thead>
              <tbody>
                {q.data!.expenses.map((e) => (
                  <tr key={e.id} className="border-t border-stone-100">
                    <td className="p-2 whitespace-nowrap">{new Date(e.spent_on).toLocaleDateString(locale)}</td>
                    <td className="p-2">{t[`cat_${e.category}`] || e.category}</td>
                    <td className="p-2">
                      {e.description}
                      {e.receipt_url ? (
                        <a href={e.receipt_url} target="_blank" rel="noopener noreferrer" className="ml-2 text-xs text-green-700 underline">{t.receipt}</a>
                      ) : null}
                    </td>
                    <td className="p-2 text-right font-bold whitespace-nowrap">{money(Number(e.amount_czk))}</td>
                    <td className="p-2 text-right whitespace-nowrap">
                      {!readOnly && (
                        <>
                          <button type="button" onClick={() => setDraft({ id: e.id, category: e.category, description: e.description, amount_czk: String(e.amount_czk), spent_on: e.spent_on, receipt_url: e.receipt_url || '' })} className="mr-2 text-stone-500 hover:text-black" aria-label={t.edit}><Pencil size={14} /></button>
                          <button type="button" onClick={() => remove(e.id)} className="text-red-500 hover:text-red-700" aria-label={t.delete}><Trash2 size={14} /></button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      ) : null}
    </section>
  );
}
