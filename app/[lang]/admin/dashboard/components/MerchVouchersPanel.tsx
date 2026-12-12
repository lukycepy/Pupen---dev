'use client';

import React, { useMemo, useState } from 'react';
import { Ban, FileDown, Plus, Save, X } from 'lucide-react';
import { authDownload } from '@/lib/http/auth-fetch';
import { effectiveVoucherStatus, type GiftVoucherRow } from '@/lib/promo/vouchers';
import { buildCsv, downloadCsv } from '@/lib/csv';
import AdminPanel from './ui/AdminPanel';

const input = 'w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm dark:bg-black dark:border-white/30';
const btn = 'inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[10px] font-black uppercase tracking-widest transition disabled:opacity-50';
const EMPTY = { amount: 500, valid_until: '', recipient_name: '', note: '', count: 1 };

/** Dárkové poukazy: vystavení (i hromadně), PDF s QR, přehled zůstatků a storno. */
export default function MerchVouchersPanel({
  vouchers,
  readOnly,
  busy,
  t,
  money,
  call,
  askConfirm,
}: {
  vouchers: GiftVoucherRow[];
  readOnly?: boolean;
  busy: boolean;
  t: Record<string, string>;
  money: (n: number) => string;
  call: (payload: Record<string, unknown>, okMsg?: string) => Promise<unknown>;
  askConfirm: (message: string, run: () => void) => void;
}) {
  const [draft, setDraft] = useState<typeof EMPTY | null>(null);
  const [filter, setFilter] = useState('');
  const rows = useMemo(
    () => vouchers.map((v) => ({ ...v, eff: effectiveVoucherStatus(v) })).filter((v) => !filter || v.eff === filter),
    [vouchers, filter],
  );
  const outstanding = vouchers.filter((v) => effectiveVoucherStatus(v) === 'active').reduce((s, v) => s + Number(v.balance), 0);

  const save = async () => {
    if (!draft) return;
    await call(
      { action: 'voucher_create', voucher: { ...draft, valid_until: draft.valid_until ? new Date(`${draft.valid_until}T23:59:59`).toISOString() : null } },
      t.voucherCreated,
    )
      .then(() => setDraft(null))
      .catch(() => {});
  };

  const exportCsv = () =>
    downloadCsv(
      'darkove-poukazy.csv',
      buildCsv([
        [t.voucherCode, t.voucherAmount, t.voucherBalance, t.voucherStatus, t.voucherValidUntil, t.voucherRecipient, t.voucherNote],
        ...rows.map((v) => [v.code, Number(v.initial_amount), Number(v.balance), t[`voucherStatus_${v.eff}`] || v.eff, v.valid_until || '', v.recipient_name || '', v.note || '']),
      ]),
    );

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <AdminPanel className="p-4"><p className="text-[10px] font-black uppercase tracking-widest text-stone-500">{t.voucherIssued}</p><p className="text-2xl font-black">{vouchers.length}</p></AdminPanel>
        <AdminPanel className="p-4"><p className="text-[10px] font-black uppercase tracking-widest text-stone-500">{t.voucherActive}</p><p className="text-2xl font-black">{vouchers.filter((v) => effectiveVoucherStatus(v) === 'active').length}</p></AdminPanel>
        <AdminPanel className="p-4"><p className="text-[10px] font-black uppercase tracking-widest text-stone-500">{t.voucherOutstanding}</p><p className="text-2xl font-black">{money(outstanding)}</p></AdminPanel>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {!readOnly && !draft ? (
          <button type="button" className={`${btn} bg-black text-white dark:bg-white dark:text-black`} onClick={() => setDraft(EMPTY)}>
            <Plus size={14} /> {t.voucherNew}
          </button>
        ) : null}
        <select className={`${input} w-auto`} value={filter} onChange={(e) => setFilter(e.target.value)} aria-label={t.voucherStatus}>
          <option value="">{t.voucherAll}</option>
          {['active', 'redeemed', 'expired', 'cancelled'].map((s) => <option key={s} value={s}>{t[`voucherStatus_${s}`]}</option>)}
        </select>
        <button type="button" className={`${btn} border-2 border-black dark:border-white`} onClick={exportCsv} disabled={!rows.length}>CSV</button>
      </div>

      {draft ? (
        <AdminPanel className="space-y-3 p-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-bold">{t.voucherAmount}<input type="number" min={1} max={100000} className={input} value={draft.amount} onChange={(e) => setDraft({ ...draft, amount: Number(e.target.value) })} /></label>
            <label className="text-xs font-bold">{t.voucherValidUntil}<input type="date" className={input} value={draft.valid_until} onChange={(e) => setDraft({ ...draft, valid_until: e.target.value })} /></label>
            <label className="text-xs font-bold">{t.voucherRecipient}<input className={input} maxLength={200} value={draft.recipient_name} onChange={(e) => setDraft({ ...draft, recipient_name: e.target.value })} /></label>
            <label className="text-xs font-bold">{t.voucherCount}<input type="number" min={1} max={50} className={input} value={draft.count} onChange={(e) => setDraft({ ...draft, count: Number(e.target.value) })} /></label>
            <label className="text-xs font-bold sm:col-span-2">{t.voucherNote}<input className={input} maxLength={500} value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} /></label>
          </div>
          <div className="flex gap-2">
            <button type="button" disabled={busy || !(draft.amount > 0)} className={`${btn} bg-green-600 text-white`} onClick={() => void save()}><Save size={14} /> {t.voucherGenerate}</button>
            <button type="button" className={`${btn} border-2 border-black dark:border-white`} onClick={() => setDraft(null)}><X size={14} /> {t.cancel}</button>
          </div>
        </AdminPanel>
      ) : null}

      <AdminPanel className="overflow-x-auto p-0">
        <table className="w-full text-left text-sm">
          <thead className="border-b text-[10px] font-black uppercase tracking-widest text-stone-500">
            <tr>
              <th className="p-3">{t.voucherCode}</th>
              <th className="p-3">{t.voucherRecipient}</th>
              <th className="p-3 text-right">{t.voucherBalance}</th>
              <th className="p-3">{t.voucherStatus}</th>
              <th className="p-3">{t.voucherValidUntil}</th>
              <th className="p-3" />
            </tr>
          </thead>
          <tbody>
            {rows.map((v) => (
              <tr key={v.id} className="border-b last:border-0">
                <td className="p-3 font-mono font-bold">{v.code}</td>
                <td className="p-3">{v.recipient_name || '–'}{v.note ? <div className="text-xs text-stone-500">{v.note}</div> : null}</td>
                <td className="p-3 text-right font-bold">{money(Number(v.balance))} <span className="text-xs text-stone-500">/ {money(Number(v.initial_amount))}</span></td>
                <td className="p-3">{t[`voucherStatus_${v.eff}`] || v.eff}</td>
                <td className="p-3">{v.valid_until ? new Date(v.valid_until).toLocaleDateString() : '–'}</td>
                <td className="p-3">
                  <span className="flex justify-end gap-2">
                    <button type="button" className={`${btn} border border-stone-300`} title="PDF" onClick={() => void authDownload(`/api/admin/merch/vouchers/${v.id}/pdf`, `poukaz-${v.code}.pdf`).catch(() => {})}>
                      <FileDown size={14} /> PDF
                    </button>
                    {!readOnly && v.eff === 'active' ? (
                      <button type="button" disabled={busy} className={`${btn} border border-red-300 text-red-700`} onClick={() => askConfirm(`${t.voucherCancelConfirm} ${v.code}`, () => void call({ action: 'voucher_cancel', id: v.id }, t.voucherCancelled).catch(() => {}))}>
                        <Ban size={14} /> {t.voucherCancel}
                      </button>
                    ) : null}
                  </span>
                </td>
              </tr>
            ))}
            {!rows.length ? <tr><td colSpan={6} className="p-6 text-center text-stone-500">{t.voucherEmpty}</td></tr> : null}
          </tbody>
        </table>
      </AdminPanel>
    </div>
  );
}
