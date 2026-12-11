'use client';

import React, { useState } from 'react';
import { Pencil, Plus, Save, Trash2, X } from 'lucide-react';
import type { MerchCouponRow } from '@/lib/merch';
import AdminPanel from './ui/AdminPanel';

type Draft = {
  id?: string;
  code: string;
  description: string;
  discount_type: 'percent' | 'fixed';
  discount_value: number;
  min_order_czk: number;
  valid_from: string;
  valid_until: string;
  max_uses: string;
  active: boolean;
};

const input = 'w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm dark:bg-black dark:border-white/30';
const btn = 'inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[10px] font-black uppercase tracking-widest transition disabled:opacity-50';
const empty: Draft = { code: '', description: '', discount_type: 'percent', discount_value: 10, min_order_czk: 0, valid_from: '', valid_until: '', max_uses: '', active: true };
const toLocal = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date(iso).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '');

/** Správa slevových kupónů (tabulka discount_coupons). */
export default function MerchCouponsPanel({
  coupons,
  readOnly,
  busy,
  t,
  money,
  call,
  askDelete,
}: {
  coupons: MerchCouponRow[];
  readOnly?: boolean;
  busy: boolean;
  t: Record<string, string>;
  money: (n: number) => string;
  call: (payload: Record<string, unknown>, okMsg?: string) => Promise<unknown>;
  askDelete: (message: string, run: () => void) => void;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const set = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));

  const save = async () => {
    if (!draft) return;
    const { id, ...c } = draft;
    await call({
      action: 'coupon_save',
      id,
      coupon: {
        ...c,
        valid_from: c.valid_from ? new Date(c.valid_from).toISOString() : null,
        valid_until: c.valid_until ? new Date(c.valid_until).toISOString() : null,
        max_uses: c.max_uses === '' ? null : Number(c.max_uses),
      },
    }).then(() => setDraft(null)).catch(() => {});
  };

  return (
    <div className="space-y-4">
      {!readOnly && !draft ? (
        <button type="button" className={`${btn} bg-black text-white dark:bg-white dark:text-black`} onClick={() => setDraft(empty)}>
          <Plus size={14} /> {t.newCoupon}
        </button>
      ) : null}

      {draft ? (
        <AdminPanel className="space-y-3 p-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-bold">{t.couponCode}<input className={input} maxLength={40} value={draft.code} onChange={(e) => set({ code: e.target.value.toUpperCase() })} /></label>
            <label className="text-xs font-bold">{t.couponDescription}<input className={input} maxLength={300} value={draft.description} onChange={(e) => set({ description: e.target.value })} /></label>
            <label className="text-xs font-bold">{t.couponType}
              <select className={input} value={draft.discount_type} onChange={(e) => set({ discount_type: e.target.value as 'percent' | 'fixed' })}>
                <option value="percent">{t.couponPercent}</option>
                <option value="fixed">{t.couponFixed}</option>
              </select>
            </label>
            <label className="text-xs font-bold">{t.couponValue}<input type="number" min={0} step="0.01" className={input} value={draft.discount_value} onChange={(e) => set({ discount_value: Number(e.target.value) })} /></label>
            <label className="text-xs font-bold">{t.couponMin}<input type="number" min={0} className={input} value={draft.min_order_czk} onChange={(e) => set({ min_order_czk: Number(e.target.value) })} /></label>
            <label className="text-xs font-bold">{t.couponMax}<input type="number" min={1} className={input} value={draft.max_uses} onChange={(e) => set({ max_uses: e.target.value })} /></label>
            <label className="text-xs font-bold">{t.couponFrom}<input type="datetime-local" className={input} value={draft.valid_from} onChange={(e) => set({ valid_from: e.target.value })} /></label>
            <label className="text-xs font-bold">{t.couponUntil}<input type="datetime-local" className={input} value={draft.valid_until} onChange={(e) => set({ valid_until: e.target.value })} /></label>
          </div>
          <label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" checked={draft.active} onChange={(e) => set({ active: e.target.checked })} />{t.couponActive}</label>
          <div className="flex gap-2">
            <button type="button" disabled={busy || draft.code.length < 3} onClick={() => void save()} className={`${btn} bg-black text-white dark:bg-white dark:text-black`}><Save size={14} /> {t.save}</button>
            <button type="button" onClick={() => setDraft(null)} className={`${btn} border-2 border-black dark:border-white`}><X size={14} /> {t.cancel}</button>
          </div>
        </AdminPanel>
      ) : null}

      {!coupons.length ? <AdminPanel className="p-6 text-sm text-stone-500">{t.noCoupons}</AdminPanel> : null}
      {coupons.map((c) => (
        <AdminPanel key={c.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="min-w-0">
            <div className="font-mono text-base font-black">{c.code} {!c.active ? <span className="text-xs font-bold text-stone-400">·</span> : null}</div>
            <div className="text-xs text-stone-500">
              {c.discount_type === 'percent' ? `${Number(c.discount_value)} %` : money(Number(c.discount_value))}
              {Number(c.min_order_czk) > 0 ? ` · min. ${money(Number(c.min_order_czk))}` : ''}
              {' · '}{t.couponUsed}: {c.used_count}{c.max_uses != null ? `/${c.max_uses}` : ''}
              {c.valid_until ? ` · → ${new Date(c.valid_until).toLocaleDateString()}` : ''}
              {!c.active ? ' · OFF' : ''}
            </div>
            {c.description ? <div className="text-xs">{c.description}</div> : null}
          </div>
          {!readOnly ? (
            <div className="flex gap-2">
              <button type="button" aria-label={t.edit} className={`${btn} border-2 border-black dark:border-white`} onClick={() => setDraft({ id: c.id, code: c.code, description: c.description || '', discount_type: c.discount_type, discount_value: Number(c.discount_value), min_order_czk: Number(c.min_order_czk), valid_from: toLocal(c.valid_from), valid_until: toLocal(c.valid_until), max_uses: c.max_uses == null ? '' : String(c.max_uses), active: c.active })}><Pencil size={14} /></button>
              <button type="button" aria-label={t.delete} className={`${btn} border-2 border-red-600 text-red-600`} onClick={() => askDelete(t.couponDeleteConfirm, () => void call({ action: 'coupon_delete', id: c.id }).catch(() => {}))}><Trash2 size={14} /></button>
            </div>
          ) : null}
        </AdminPanel>
      ))}
    </div>
  );
}
