'use client';

/* eslint-disable @next/next/no-img-element -- QR platba je data URI */
import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import QRCode from 'qrcode';
import Notice from '@/app/components/ui/Notice';
import { primaryButtonClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';
import { variantSlots, type Product, type ShopConfig, type Variant } from '@/lib/shop';
import { buildPaymentSpayd, isValidIban } from '@/lib/spayd';

type Catalog = { products: Product[]; variants: Variant[]; config: ShopConfig };
type QueuedSale = { member: boolean; items: { product_id: string; qty: number; variants: string[] }[] };
const CATALOG_KEY = 'pupen_pos_catalog';
const QUEUE_KEY = 'pupen_pos_queue';
const readLocal = <T,>(key: string, fallback: T): T => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback;
  } catch {
    return fallback;
  }
};

type Line = { product: Product; variants: string[]; label: string };

/** Pokladní režim na stánku (SHP-020): klepnutí přidá kus, zaplaceno hotově nebo QR. */
export default function Pos() {
  const t = useDictionary().admin.shop;
  const lang = useLang();
  const client = useQueryClient();
  const [cart, setCart] = useState<Line[]>([]);
  const [memberPrice, setMemberPrice] = useState(false);
  const [qr, setQr] = useState<{ img: string; total: number } | null>(null);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [queued, setQueued] = useState(0);
  const [cached, setCached] = useState<Catalog | null>(null);
  const query = useQuery({
    queryKey: ['admin', 'shop'],
    queryFn: async () => {
      const d = await authFetch<Catalog>('/api/admin/shop');
      // Do paměti zařízení jde jen katalog potřebný pro prodej (bez objednávek a osobních údajů).
      try {
        localStorage.setItem(CATALOG_KEY, JSON.stringify({ products: d.products, variants: d.variants, config: d.config }));
      } catch {
        /* plné úložiště: offline režim se jen nepoužije */
      }
      return d;
    },
    retry: 1,
  });
  useEffect(() => {
    setCached(readLocal<Catalog | null>(CATALOG_KEY, null));
    setQueued(readLocal<QueuedSale[]>(QUEUE_KEY, []).length);
  }, []);
  const offline = query.isError && !!cached;
  const data = { data: query.data ?? (offline ? cached : undefined) } as { data: Catalog | undefined };
  const flush = useCallback(async () => {
    const queue = readLocal<QueuedSale[]>(QUEUE_KEY, []);
    const rest: QueuedSale[] = [];
    for (const sale of queue) {
      try {
        await authFetch('/api/admin/shop', { method: 'POST', body: JSON.stringify({ action: 'pos', member: sale.member, payment: 'cash', tip: 0, items: sale.items }) });
      } catch {
        rest.push(sale);
      }
    }
    localStorage.setItem(QUEUE_KEY, JSON.stringify(rest));
    setQueued(rest.length);
    if (rest.length < queue.length) void client.invalidateQueries({ queryKey: ['admin', 'shop'] });
  }, [client]);
  useEffect(() => {
    window.addEventListener('online', flush);
    if (navigator.onLine) void flush();
    return () => window.removeEventListener('online', flush);
  }, [flush]);
  const sell = useMutation({
    mutationFn: (payment: 'cash' | 'qr') =>
      authFetch<{ total: number; token: string }>('/api/admin/shop', { method: 'POST', body: JSON.stringify({ action: 'pos', member: memberPrice, payment, tip: 0, items: cart.map((l) => ({ product_id: l.product.id, qty: 1, variants: l.variants })) }) }),
    onSuccess: async (res, payment) => {
      setCart([]);
      setMemberPrice(false);
      setMessage({ tone: 'success', text: fmt(t.sold, { total: res.total }) });
      void client.invalidateQueries({ queryKey: ['admin', 'shop'] });
      const iban = data.data?.config.iban ?? '';
      if (payment === 'qr' && isValidIban(iban)) {
        // VS objednávky si vezme platba z jejího detailu; na stánku stačí částka a číslo.
        const order = await authFetch<{ orders: { token: string; vs: string; number: number }[] }>('/api/admin/shop').then((d) => d.orders.find((o) => o.token === res.token));
        if (order) setQr({ total: res.total, img: await QRCode.toDataURL(buildPaymentSpayd({ iban, amount: res.total, variableSymbol: order.vs, message: `Pupen ${order.number}` }), { width: 360, margin: 2 }) });
      }
    },
    onError: (_e, payment) => {
      // Bez připojení se hotovostní prodej uloží do fronty a odešle se po obnovení spojení; QR platba bez serveru nejde.
      if (payment === 'cash' && (offline || !navigator.onLine)) {
        const queue = [...readLocal<QueuedSale[]>(QUEUE_KEY, []), { member: memberPrice, items: cart.map((l) => ({ product_id: l.product.id, qty: 1, variants: l.variants })) }];
        localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
        setQueued(queue.length);
        setCart([]);
        setMemberPrice(false);
        setMessage({ tone: 'success', text: t.queuedSale });
        return;
      }
      setMessage({ tone: 'error', text: t.sellError });
    },
  });
  const total = cart.reduce((s, l) => s + (memberPrice && l.product.member_price_czk !== null ? l.product.member_price_czk : l.product.price_czk), 0);
  const tiles = (data.data?.products ?? [])
    .filter((p) => p.active && p.category !== 'voucher' && p.category !== 'bundle' && p.category !== 'digital')
    .flatMap((product) => data.data!.variants.filter((v) => variantSlots(product).some((s) => s.product_id === v.product_id) && v.active).map((v) => ({ product, v })));

  return (
    <div className="workspace mx-auto max-w-3xl space-y-4 p-4 text-black dark:text-white">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-extrabold">{t.pos}</h1>
        <Link href={`/${lang}/admin?tab=shop`} className={smallButtonClass}>{t.back}</Link>
      </div>
      {offline ? <Notice tone="info">{t.offlineMode}</Notice> : null}
      {queued ? <Notice tone="info">{fmt(t.queuedCount, { n: queued })}</Notice> : null}
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {tiles.map(({ product, v }) => (
          <button key={v.id} type="button" disabled={v.stock - cart.filter((l) => l.variants[0] === v.id).length < 1} className="rounded-2xl border-2 border-black p-4 text-left text-sm font-bold hover:border-green-600 focus-visible:ring-2 focus-visible:ring-green-500 disabled:opacity-40 dark:border-white" onClick={() => { setQr(null); setCart((c) => [...c, { product, variants: [v.id], label: `${product.name_cs} ${v.label}` }]); }}>
            {product.name_cs}
            <span className="block">{v.label} · {product.price_czk} Kč · {v.stock}×</span>
          </button>
        ))}
      </div>
      {cart.length ? (
        <div className="space-y-2 rounded-2xl border-2 border-black p-4 dark:border-white">
          {cart.map((l, i) => (
            <button key={i} type="button" className="block text-sm font-bold hover:line-through" onClick={() => setCart((c) => c.filter((_, n) => n !== i))}>
              {l.label} · {l.product.price_czk} Kč
            </button>
          ))}
          <label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" checked={memberPrice} onChange={(e) => setMemberPrice(e.target.checked)} />{t.memberPrice}</label>
          <p className="text-2xl font-extrabold">{total} Kč</p>
          <div className="flex gap-2">
            <button type="button" className={primaryButtonClass} disabled={sell.isPending} onClick={() => sell.mutate('cash')}>{t.cash}</button>
            <button type="button" className={smallButtonClass} disabled={sell.isPending} onClick={() => sell.mutate('qr')}>{t.qr}</button>
          </div>
        </div>
      ) : null}
      {qr ? <img src={qr.img} alt={fmt(t.sold, { total: qr.total })} className="mx-auto w-full max-w-xs rounded-2xl border-2 border-black bg-white p-2" /> : null}
    </div>
  );
}
