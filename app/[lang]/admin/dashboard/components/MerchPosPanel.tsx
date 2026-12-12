'use client';

import React, { useMemo, useState } from 'react';
import { Loader2, Minus, Plus } from 'lucide-react';
import { authJson } from '@/lib/http/auth-fetch';
import { variantLabel, type MerchItemRow, type MerchVariantRow } from '@/lib/merch';
import PaymentQrCard from '@/app/components/payments/PaymentQrCard';
import AdminPanel from './ui/AdminPanel';

type Placed = { id: string; vs: string; pickupCode: string; total: number; discount: number; voucher?: number; message: string; method: 'cash' | 'qr_pos' };

const btn = 'inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-3 text-xs font-black uppercase tracking-widest transition disabled:opacity-50';

/** Mobilní pokladna: rychlé naklikání položek na stánku, platba hotově nebo QR kódem. */
export default function MerchPosPanel({
  lang,
  items,
  variants,
  readOnly,
  t,
  money,
  onDone,
}: {
  lang: string;
  items: MerchItemRow[];
  variants: MerchVariantRow[];
  readOnly?: boolean;
  t: Record<string, string>;
  money: (n: number) => string;
  onDone: () => void;
}) {
  const [cart, setCart] = useState<Record<string, number>>({});
  const [coupon, setCoupon] = useState('');
  const [voucher, setVoucher] = useState('');
  const [busy, setBusy] = useState<'' | 'cash' | 'qr_pos'>('');
  const [error, setError] = useState('');
  const [placed, setPlaced] = useState<Placed | null>(null);

  const rows = useMemo(() => {
    const byItem = new Map(items.map((i) => [i.id, i]));
    return variants
      .filter((v) => v.active && byItem.get(v.item_id)?.active)
      .map((v) => ({ v, item: byItem.get(v.item_id)! }))
      .sort((a, b) => a.item.sort_order - b.item.sort_order || a.item.name_cs.localeCompare(b.item.name_cs, 'cs'));
  }, [items, variants]);
  const lines = rows.filter((r) => (cart[r.v.id] || 0) > 0);
  const subtotal = lines.reduce((s, r) => s + cart[r.v.id] * Number(r.item.price_czk), 0);

  const change = (vid: string, delta: number, max: number) =>
    setCart((c) => {
      const next = Math.max(0, Math.min(max, (c[vid] || 0) + delta));
      const { [vid]: _drop, ...rest } = c;
      void _drop;
      return next > 0 ? { ...rest, [vid]: next } : rest;
    });

  const charge = async (method: 'cash' | 'qr_pos') => {
    if (!lines.length || busy) return;
    setBusy(method);
    setError('');
    try {
      const res = await authJson<{ order: Omit<Placed, 'method'> }>('/api/admin/merch', {
        method: 'POST',
        json: { action: 'pos_order', method, coupon, voucher, lang, items: lines.map((r) => ({ variant_id: r.v.id, qty: cart[r.v.id] })) },
      });
      setPlaced({ ...res.order, method });
      setCart({});
      setCoupon('');
      setVoucher('');
      onDone();
    } catch (e) {
      const code = e instanceof Error ? e.message : String(e);
      setError(t[`err_${code}`] || code);
      onDone();
    } finally {
      setBusy('');
    }
  };

  if (placed) {
    return (
      <AdminPanel className="mx-auto max-w-md space-y-4 p-5 text-center">
        <h3 className="text-lg font-black">{t.posCharged}</h3>
        <p className="text-2xl font-black">{money(placed.total)}</p>
        {placed.voucher ? <p className="text-xs font-bold text-green-700">{t.posVoucherApplied}: −{money(placed.voucher)}</p> : null}
        {placed.discount > 0 ? <p className="text-xs font-bold text-green-700">{t.discount}: −{money(placed.discount)}</p> : null}
        {placed.method === 'cash' ? (
          <p className="text-sm font-bold text-green-700">{t.posCashDone}</p>
        ) : (
          <>
            <p className="text-sm font-bold text-amber-700">{t.posQrWaiting}</p>
            <PaymentQrCard lang={lang} amount={placed.total} vs={placed.vs} message={placed.message} compact />
          </>
        )}
        <p className="font-mono text-xs text-stone-500">VS {placed.vs} · {placed.pickupCode}</p>
        <button type="button" className={`${btn} w-full bg-black text-white dark:bg-white dark:text-black`} onClick={() => setPlaced(null)}>
          {t.posNew}
        </button>
      </AdminPanel>
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
      <AdminPanel className="p-3">
        <p className="mb-2 text-[10px] font-black uppercase tracking-widest text-stone-500">{t.posPickVariant}</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {rows.map(({ v, item }) => {
            const soldOut = v.stock_qty <= 0;
            const inCart = cart[v.id] || 0;
            return (
              <button
                key={v.id}
                type="button"
                disabled={readOnly || soldOut || inCart >= v.stock_qty}
                onClick={() => change(v.id, 1, v.stock_qty)}
                className={`relative min-h-[84px] touch-manipulation rounded-2xl border-2 p-3 text-left transition active:scale-95 disabled:opacity-40 ${inCart ? 'border-black dark:border-white' : 'border-stone-200 dark:border-white/20'}`}
              >
                <span className="block text-sm font-black leading-tight">{lang === 'en' ? item.name_en || item.name_cs : item.name_cs}</span>
                <span className="block text-xs text-stone-500">{variantLabel(v) || '—'}</span>
                <span className="mt-1 block text-xs font-bold">{money(Number(item.price_czk))}{soldOut ? ` · ${t.posSoldOut}` : ` · ${v.stock_qty}×`}</span>
                {inCart ? <span className="absolute right-2 top-2 rounded-full bg-black px-2 py-0.5 text-xs font-black text-white dark:bg-white dark:text-black">{inCart}</span> : null}
              </button>
            );
          })}
        </div>
      </AdminPanel>

      <AdminPanel className="h-fit space-y-3 p-4 lg:sticky lg:top-4">
        <h3 className="text-[10px] font-black uppercase tracking-widest text-stone-500">{t.posCart}</h3>
        {!lines.length ? <p className="text-sm text-stone-500">{t.posEmpty}</p> : null}
        <ul className="space-y-2">
          {lines.map(({ v, item }) => (
            <li key={v.id} className="flex items-center justify-between gap-2 text-sm">
              <span className="min-w-0 flex-1 truncate font-bold">{item.name_cs} <span className="font-normal text-stone-500">{variantLabel(v)}</span></span>
              <span className="flex items-center gap-1">
                <button type="button" aria-label="−" className="rounded-lg border p-2" onClick={() => change(v.id, -1, v.stock_qty)}><Minus size={14} /></button>
                <span className="w-6 text-center font-black">{cart[v.id]}</span>
                <button type="button" aria-label="+" disabled={cart[v.id] >= v.stock_qty} className="rounded-lg border p-2 disabled:opacity-40" onClick={() => change(v.id, 1, v.stock_qty)}><Plus size={14} /></button>
              </span>
            </li>
          ))}
        </ul>
        <input value={coupon} onChange={(e) => setCoupon(e.target.value.toUpperCase())} maxLength={40} placeholder={t.posCoupon} className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm uppercase dark:border-white/30 dark:bg-black" />
        <input value={voucher} onChange={(e) => setVoucher(e.target.value.toUpperCase())} maxLength={40} placeholder={t.posVoucher} className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 font-mono text-sm uppercase dark:border-white/30 dark:bg-black" />
        <div className="flex justify-between border-t pt-3 text-lg font-black"><span>{t.posTotal}</span><span>{money(subtotal)}</span></div>
        {error ? <p className="text-xs font-bold text-red-600" role="alert">{error}</p> : null}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" disabled={readOnly || !lines.length || !!busy} onClick={() => void charge('cash')} className={`${btn} bg-green-600 text-white`}>
            {busy === 'cash' ? <Loader2 className="animate-spin" size={14} /> : null}{t.posCash}
          </button>
          <button type="button" disabled={readOnly || !lines.length || !!busy} onClick={() => void charge('qr_pos')} className={`${btn} bg-black text-white dark:bg-white dark:text-black`}>
            {busy === 'qr_pos' ? <Loader2 className="animate-spin" size={14} /> : null}{t.posQr}
          </button>
        </div>
      </AdminPanel>
    </div>
  );
}
