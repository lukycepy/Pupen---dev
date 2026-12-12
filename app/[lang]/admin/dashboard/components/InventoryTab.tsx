'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Loader2 } from 'lucide-react';
import { useToast } from '@/app/context/ToastContext';
import { authDownload, authJson } from '@/lib/http/auth-fetch';
import LoanProtocolDialog from './LoanProtocolDialog';
import { buildCsv, downloadCsv } from '@/lib/csv';
import { INVENTORY_CATEGORIES, INVENTORY_CATEGORY_LABELS, INVENTORY_STATUSES, INVENTORY_STATUS_LABELS, LOAN_STATUS_LABELS, outQty, todayIso } from '@/lib/ops/inventory';
import AdminModuleHeader from './ui/AdminModuleHeader';

type Item = { id: string; name: string; category: string; inventory_number: string | null; location: string | null; total_qty: number; status: string; note: string | null };
type Loan = { id: string; item_id: string; borrower_name: string | null; borrower_contact: string | null; borrower?: { full_name?: string; email?: string } | null; qty: number; date_from: string; date_to: string; purpose: string | null; status: string; return_note: string | null };

const btn = 'inline-flex items-center rounded-xl px-3 py-2 text-[10px] font-black uppercase tracking-widest border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-50';
const input = 'bg-stone-50 border border-stone-200 rounded-xl px-3 py-2 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-green-500';
const EMPTY = { name: '', category: 'tech', inventory_number: '', location: '', total_qty: 1, status: 'ok', note: '' };
const EMPTY_LOAN = { item_id: '', borrower_name: '', borrower_contact: '', qty: 1, date_from: '', date_to: '', purpose: '' };

export default function InventoryTab({ lang, readOnly }: { lang: string; readOnly?: boolean }) {
  const en = lang === 'en';
  const tx = (cs: string, e: string) => (en ? e : cs);
  const lbl = (m: Record<string, { cs: string; en: string }>, k: string) => (m[k] ? (en ? m[k].en : m[k].cs) : k);
  const { showToast } = useToast();
  const qc = useQueryClient();
  const [form, setForm] = useState<Record<string, any>>(EMPTY);
  const [editId, setEditId] = useState<string | null>(null);
  const [loan, setLoan] = useState<Record<string, any>>(EMPTY_LOAN);
  const [stock, setStock] = useState<Record<string, { total_qty: number; status: string }> | null>(null);
  const [busy, setBusy] = useState(false);
  const [protocol, setProtocol] = useState<{ loanId: string; kind: 'handover' | 'return'; borrower: string } | null>(null);
  const q = useQuery({ queryKey: ['admin_inventory'], queryFn: () => authJson<{ items: Item[]; loans: Loan[] }>('/api/admin/inventory') });
  const items = q.data?.items || [];
  const loans = q.data?.loans || [];
  const today = todayIso();

  const call = async (payload: Record<string, unknown>) => {
    setBusy(true);
    try {
      await authJson('/api/admin/inventory', { method: 'POST', json: payload });
      await qc.invalidateQueries({ queryKey: ['admin_inventory'] });
      return true;
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Error', 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };
  const exportCsv = () => {
    const rows = [['Inventární číslo', 'Název', 'Kategorie', 'Umístění', 'Celkem ks', 'Venku ks', 'Stav', 'Poznámka'],
      ...items.map((i) => [i.inventory_number || '', i.name, lbl(INVENTORY_CATEGORY_LABELS, i.category), i.location || '', i.total_qty, outQty(loans as any[], i.id), lbl(INVENTORY_STATUS_LABELS, i.status), i.note || ''])];
    downloadCsv(`majetek-${today}.csv`, buildCsv(rows));
  };
  const itemName = (id: string) => items.find((i) => i.id === id)?.name || '—';
  const h3 = 'text-xs font-black uppercase tracking-widest';
  const dis = readOnly || busy;

  return (
    <div className="space-y-8">
      <AdminModuleHeader title={tx('Majetek a půjčovna', 'Inventory & loans')} description={tx('Evidence vybavení spolku, schvalování výpůjček a inventura.', 'Association equipment, loan approvals and stocktaking.')} />
      {q.isLoading ? <Loader2 className="animate-spin text-stone-300" /> : null}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className={h3}>{tx('Položky', 'Items')}</h3>
          <button className={btn} onClick={exportCsv}><Download size={12} className="mr-1" />CSV</button>
          {!readOnly && !stock ? <button className={btn} onClick={() => setStock(Object.fromEntries(items.map((i) => [i.id, { total_qty: i.total_qty, status: i.status }])))}>{tx('Rychlá inventura', 'Quick stocktake')}</button> : null}
          {stock ? (<>
            <button className={btn} disabled={busy} onClick={async () => { if (await call({ action: 'stocktake', rows: Object.entries(stock).map(([id, v]) => ({ id, ...v })) })) setStock(null); }}>{tx('Uložit inventuru', 'Save stocktake')}</button>
            <button className={btn} onClick={() => setStock(null)}>{tx('Zrušit', 'Cancel')}</button>
          </>) : null}
        </div>
        <div className="overflow-x-auto rounded-2xl border border-stone-200 bg-white">
          <table className="w-full text-sm">
            <thead className="text-[10px] uppercase tracking-widest text-stone-500"><tr>
              {[tx('Inv. č.', 'Inv. no.'), tx('Název', 'Name'), tx('Kategorie', 'Category'), tx('Umístění', 'Location'), tx('Ks', 'Qty'), tx('Venku', 'Out'), tx('Stav', 'Status'), ''].map((h, i) => <th key={i} className="px-3 py-2 text-left">{h}</th>)}
            </tr></thead>
            <tbody>
              {items.map((i) => {
                const s = stock?.[i.id];
                return (
                  <tr key={i.id} className="border-t border-stone-100">
                    <td className="px-3 py-2">{i.inventory_number || '—'}</td>
                    <td className="px-3 py-2 font-bold">{i.name}</td>
                    <td className="px-3 py-2">{lbl(INVENTORY_CATEGORY_LABELS, i.category)}</td>
                    <td className="px-3 py-2">{i.location || '—'}</td>
                    <td className="px-3 py-2">{s ? <input type="number" min={0} className={`${input} w-20`} value={s.total_qty} onChange={(e) => setStock({ ...stock!, [i.id]: { ...s, total_qty: Number(e.target.value) } })} /> : i.total_qty}</td>
                    <td className="px-3 py-2">{outQty(loans as any[], i.id)}</td>
                    <td className="px-3 py-2">{s ? (
                      <select className={input} value={s.status} onChange={(e) => setStock({ ...stock!, [i.id]: { ...s, status: e.target.value } })}>{INVENTORY_STATUSES.map((st) => <option key={st} value={st}>{lbl(INVENTORY_STATUS_LABELS, st)}</option>)}</select>
                    ) : lbl(INVENTORY_STATUS_LABELS, i.status)}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{!readOnly ? (<>
                      <button className={btn} onClick={() => { setEditId(i.id); setForm({ ...i, inventory_number: i.inventory_number || '', location: i.location || '', note: i.note || '' }); }}>{tx('Upravit', 'Edit')}</button>{' '}
                      <button className={btn} disabled={busy} onClick={() => { if (confirm(tx('Smazat položku i s výpůjčkami?', 'Delete item and its loans?'))) void call({ action: 'item_delete', id: i.id }); }}>×</button>
                    </>) : null}</td>
                  </tr>
                );
              })}
              {!items.length && !q.isLoading ? <tr><td colSpan={8} className="px-3 py-6 text-center text-stone-400">{tx('Zatím žádný majetek.', 'No items yet.')}</td></tr> : null}
            </tbody>
          </table>
        </div>
        {!readOnly ? (
          <div className="grid gap-2 md:grid-cols-4">
            <input className={input} placeholder={tx('Název', 'Name')} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <select className={input} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{INVENTORY_CATEGORIES.map((c) => <option key={c} value={c}>{lbl(INVENTORY_CATEGORY_LABELS, c)}</option>)}</select>
            <input className={input} placeholder={tx('Inventární číslo', 'Inventory number')} value={form.inventory_number} onChange={(e) => setForm({ ...form, inventory_number: e.target.value })} />
            <input className={input} placeholder={tx('Umístění (klubovna A51, sklad…)', 'Location')} value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
            <input type="number" min={0} className={input} value={form.total_qty} onChange={(e) => setForm({ ...form, total_qty: e.target.value })} />
            <select className={input} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>{INVENTORY_STATUSES.map((c) => <option key={c} value={c}>{lbl(INVENTORY_STATUS_LABELS, c)}</option>)}</select>
            <input className={`${input} md:col-span-2`} placeholder={tx('Poznámka', 'Note')} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            <div className="flex gap-2">
              <button className={btn} disabled={dis} onClick={async () => { if (await call({ action: 'item_save', id: editId, ...form })) { setForm(EMPTY); setEditId(null); } }}>{editId ? tx('Uložit změny', 'Save') : tx('Přidat položku', 'Add item')}</button>
              {editId ? <button className={btn} onClick={() => { setEditId(null); setForm(EMPTY); }}>{tx('Zrušit', 'Cancel')}</button> : null}
            </div>
          </div>
        ) : null}
      </section>

      <section className="space-y-3">
        <h3 className={h3}>{tx('Výpůjčky', 'Loans')}</h3>
        <div className="space-y-2">
          {loans.map((l) => {
            const late = l.status === 'overdue' || (l.status === 'borrowed' && l.date_to < today);
            return (
              <div key={l.id} className={`flex flex-wrap items-center gap-3 rounded-2xl border p-3 text-sm ${late ? 'border-red-300 bg-red-50' : 'border-stone-200 bg-white'}`}>
                <div className="min-w-0 flex-1">
                  <div className="font-bold">{itemName(l.item_id)} × {l.qty}</div>
                  <div className="text-xs text-stone-500">{l.borrower?.full_name || l.borrower_name || '—'} {l.borrower_contact ? `(${l.borrower_contact})` : ''} · {l.date_from} → {l.date_to}{l.purpose ? ` · ${l.purpose}` : ''}{l.return_note ? ` · ${l.return_note}` : ''}</div>
                </div>
                <span className={`text-[10px] font-black uppercase tracking-widest ${late ? 'text-red-700' : 'text-stone-500'}`}>{lbl(LOAN_STATUS_LABELS, late ? 'overdue' : l.status)}</span>
                {!readOnly ? (<>
                  {l.status === 'requested' ? (<>
                    <button className={btn} disabled={busy} onClick={() => void call({ action: 'loan_status', id: l.id, status: 'borrowed' })}>{tx('Schválit / půjčeno', 'Approve / lent')}</button>
                    <button className={btn} disabled={busy} onClick={() => void call({ action: 'loan_status', id: l.id, status: 'rejected' })}>{tx('Zamítnout', 'Reject')}</button>
                  </>) : null}
                  {l.status === 'borrowed' || l.status === 'overdue' ? <button className={btn} disabled={busy} onClick={() => { const note = prompt(tx('Poznámka při vrácení (stav věci)', 'Return note')) ; if (note !== null) void call({ action: 'loan_status', id: l.id, status: 'returned', return_note: note }); }}>{tx('Vráceno', 'Returned')}</button> : null}
                  {l.status !== 'rejected' ? <button className={btn} disabled={busy} onClick={() => setProtocol({ loanId: l.id, kind: l.status === 'requested' ? 'handover' : l.status === 'returned' ? 'return' : 'handover', borrower: l.borrower?.full_name || l.borrower_name || '' })}>{tx('Protokol s podpisem', 'Signed protocol')}</button> : null}
                  {l.status === 'borrowed' || l.status === 'overdue' ? <button className={btn} disabled={busy} onClick={() => setProtocol({ loanId: l.id, kind: 'return', borrower: l.borrower?.full_name || l.borrower_name || '' })}>{tx('Vratný protokol', 'Return protocol')}</button> : null}
                  <button className={btn} disabled={busy} onClick={() => { if (confirm(tx('Smazat výpůjčku?', 'Delete loan?'))) void call({ action: 'loan_delete', id: l.id }); }}>×</button>
                </>) : null}
                {l.status !== 'requested' && l.status !== 'rejected' ? (
                  <button className={btn} onClick={() => void authDownload(`/api/admin/inventory/protocol?loan_id=${l.id}&kind=${l.status === 'returned' ? 'return' : 'handover'}`, `protokol-${l.id.slice(0, 8)}.pdf`).catch(() => showToast(tx('Protokol zatím neexistuje.', 'No protocol yet.'), 'error'))}><Download size={12} /></button>
                ) : null}
              </div>
            );
          })}
          {!loans.length && !q.isLoading ? <p className="text-sm text-stone-400">{tx('Žádné výpůjčky.', 'No loans.')}</p> : null}
        </div>
        {!readOnly ? (
          <div className="grid gap-2 md:grid-cols-4">
            <select className={input} value={loan.item_id} onChange={(e) => setLoan({ ...loan, item_id: e.target.value })}><option value="">{tx('— položka —', '— item —')}</option>{items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select>
            <input className={input} placeholder={tx('Jméno vypůjčitele', 'Borrower')} value={loan.borrower_name} onChange={(e) => setLoan({ ...loan, borrower_name: e.target.value })} />
            <input className={input} placeholder={tx('Kontakt', 'Contact')} value={loan.borrower_contact} onChange={(e) => setLoan({ ...loan, borrower_contact: e.target.value })} />
            <input type="number" min={1} className={input} value={loan.qty} onChange={(e) => setLoan({ ...loan, qty: e.target.value })} />
            <input type="date" className={input} value={loan.date_from} onChange={(e) => setLoan({ ...loan, date_from: e.target.value })} />
            <input type="date" className={input} value={loan.date_to} onChange={(e) => setLoan({ ...loan, date_to: e.target.value })} />
            <input className={input} placeholder={tx('Účel / akce', 'Purpose / event')} value={loan.purpose} onChange={(e) => setLoan({ ...loan, purpose: e.target.value })} />
            <button className={btn} disabled={dis} onClick={async () => { if (await call({ action: 'loan_create', ...loan })) setLoan(EMPTY_LOAN); }}>{tx('Zapsat výpůjčku', 'Add loan')}</button>
          </div>
        ) : null}
      </section>
      {protocol ? <LoanProtocolDialog loanId={protocol.loanId} kind={protocol.kind} defaultBorrower={protocol.borrower} onClose={() => setProtocol(null)} /> : null}
    </div>
  );
}
