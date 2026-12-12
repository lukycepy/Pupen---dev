'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import { CheckCircle2, Loader2, Minus, Plus, ShoppingBag, ShoppingCart, Trash2 } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import PaymentQrCard from '@/app/components/payments/PaymentQrCard';
import CopyButton from '@/app/components/CopyButton';
import PrivacyNotice from '@/app/components/PrivacyNotice';
import { supabase } from '@/lib/supabase';
import { MERCH_CATEGORIES, variantLabel, type MerchCategory } from '@/lib/merch';

type Variant = { id: string; size: string | null; color: string | null; stock_qty: number };
type Item = {
  id: string;
  name_cs: string;
  name_en: string | null;
  description_cs: string;
  description_en: string;
  price_czk: number;
  image_url: string | null;
  category: MerchCategory;
  variants: Variant[];
};
type CartLine = { variant_id: string; qty: number };
type PlacedOrder = { id: string; vs: string; pickupCode: string; total: number; message: string; email: string };

const CART_KEY = 'pupen_merch_cart_v1';
const ORDER_KEY = 'pupen_merch_last_order_v1';

function readCart(): CartLine[] {
  try {
    const raw = JSON.parse(localStorage.getItem(CART_KEY) || '[]');
    return Array.isArray(raw)
      ? raw.filter((l) => l && typeof l.variant_id === 'string' && Number(l.qty) > 0).map((l) => ({ variant_id: l.variant_id, qty: Math.min(50, Math.floor(Number(l.qty))) }))
      : [];
  } catch {
    return [];
  }
}

export default function MerchShopClient({ lang }: { lang: 'cs' | 'en' }) {
  const t = useDictionary().merchPage as Record<string, string>;
  const en = lang === 'en';
  const locale = en ? 'en-GB' : 'cs-CZ';
  const money = (n: number) => `${Number(n || 0).toLocaleString(locale, { maximumFractionDigits: 2 })} Kč`;

  const [items, setItems] = useState<Item[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [category, setCategory] = useState<'' | MerchCategory>('');
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [cart, setCart] = useState<CartLine[]>([]);
  const [cartReady, setCartReady] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [note, setNote] = useState('');
  const [prefilled, setPrefilled] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState('');
  const [placed, setPlaced] = useState<PlacedOrder | null>(null);

  const load = () =>
    fetch('/api/merch', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j) => setItems(Array.isArray(j.items) ? j.items : []))
      .catch(() => setLoadError(true));

  useEffect(() => {
    load();
    setCart(readCart());
    setCartReady(true);
    try {
      const last = JSON.parse(sessionStorage.getItem(ORDER_KEY) || 'null');
      if (last && last.vs) setPlaced(last);
    } catch {}
    supabase.auth.getSession().then(async ({ data }) => {
      const user = data.session?.user;
      if (!user) return;
      const prof = await supabase.from('profiles').select('first_name, last_name, email').eq('id', user.id).maybeSingle();
      const fullName = [prof.data?.first_name, prof.data?.last_name].filter(Boolean).join(' ').trim();
      setName((cur) => cur || fullName);
      setEmail((cur) => cur || prof.data?.email || user.email || '');
      setPrefilled(true);
    });
  }, []);

  useEffect(() => {
    if (cartReady) localStorage.setItem(CART_KEY, JSON.stringify(cart));
  }, [cart, cartReady]);

  const variantIndex = useMemo(() => {
    const m = new Map<string, { item: Item; variant: Variant }>();
    for (const item of items || []) for (const variant of item.variants) m.set(variant.id, { item, variant });
    return m;
  }, [items]);

  // Položky, které z katalogu zmizely, z košíku tiše odstraníme.
  const cartLines = cart.map((l) => ({ ...l, ref: variantIndex.get(l.variant_id) })).filter((l) => l.ref);
  const total = cartLines.reduce((s, l) => s + l.qty * Number(l.ref!.item.price_czk), 0);
  const [couponInput, setCouponInput] = useState('');
  const [coupon, setCoupon] = useState<{ code: string; discount: number } | null>(null);
  const [couponError, setCouponError] = useState('');
  const applyCoupon = async () => {
    setCouponError('');
    const code = couponInput.trim();
    if (!code) return;
    const res = await fetch('/api/merch/coupon', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, subtotal: total }) }).catch(() => null);
    const j = await res?.json().catch(() => ({}));
    if (!res?.ok || !j?.ok) {
      setCoupon(null);
      setCouponError(t[`err_${j?.error}`] || t.err_generic);
      return;
    }
    setCoupon({ code: j.code, discount: Number(j.discount) });
  };
  // Změna košíku zneplatní spočítanou slevu – přepočítá se znovu.
  useEffect(() => {
    if (coupon) {
      setCoupon(null);
      if (couponInput.trim() && total > 0) void applyCoupon();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [total]);
  const afterCoupon = Math.max(0, total - (coupon?.discount || 0));
  const [voucherInput, setVoucherInput] = useState('');
  const [voucher, setVoucher] = useState<{ code: string; balance: number } | null>(null);
  const [voucherError, setVoucherError] = useState('');
  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get('voucher');
    if (fromUrl) setVoucherInput(fromUrl.toUpperCase().slice(0, 40));
  }, []);
  const applyVoucher = async () => {
    setVoucherError('');
    const code = voucherInput.trim();
    if (!code) return;
    const res = await fetch('/api/merch/voucher', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, payable: afterCoupon }) }).catch(() => null);
    const j = await res?.json().catch(() => ({}));
    if (!res?.ok || !j?.ok) {
      setVoucher(null);
      setVoucherError(t[`err_${j?.error}`] || t.err_generic);
      return;
    }
    setVoucher({ code: j.code, balance: Number(j.balance) });
  };
  const voucherUsed = voucher ? Math.min(voucher.balance, afterCoupon) : 0;
  const payable = Math.max(0, afterCoupon - voucherUsed);
  const itemName = (i: Item) => (en ? i.name_en || i.name_cs : i.name_cs);

  const addToCart = (item: Item) => {
    const vid = selected[item.id] || (item.variants.length === 1 ? item.variants[0].id : '');
    const v = item.variants.find((x) => x.id === vid);
    if (!v || v.stock_qty < 1) return;
    setCart((cur) => {
      const existing = cur.find((l) => l.variant_id === vid);
      if (existing) return cur.map((l) => (l.variant_id === vid ? { ...l, qty: Math.min(v.stock_qty, l.qty + 1, 50) } : l));
      return [...cur, { variant_id: vid, qty: 1 }];
    });
    setFlash(t.added);
    setTimeout(() => setFlash(''), 1800);
  };
  const setQty = (vid: string, qty: number) => {
    const max = Math.min(50, variantIndex.get(vid)?.variant.stock_qty ?? 50);
    setCart((cur) => (qty <= 0 ? cur.filter((l) => l.variant_id !== vid) : cur.map((l) => (l.variant_id === vid ? { ...l, qty: Math.min(max, qty) } : l))));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cartLines.length) return;
    setSubmitting(true);
    setError('');
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      const res = await fetch('/api/merch/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ name, email, note, lang, coupon: coupon?.code || '', voucher: voucher?.code || '', items: cartLines.map((l) => ({ variant_id: l.variant_id, qty: l.qty })) }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(t[`err_${j?.error}`] || t.err_generic);
        if (j?.error === 'MERCH_OUT_OF_STOCK' || j?.error === 'MERCH_VARIANT_UNAVAILABLE') load();
        return;
      }
      const order: PlacedOrder = { ...j.order, email };
      setPlaced(order);
      sessionStorage.setItem(ORDER_KEY, JSON.stringify(order));
      setCart([]);
      setNote('');
      setCoupon(null);
      setCouponInput('');
      setVoucher(null);
      setVoucherInput('');
      load();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      setError(t.err_generic);
    } finally {
      setSubmitting(false);
    }
  };

  if (placed) {
    return (
      <div className="mt-8 grid gap-6 md:grid-cols-2">
        <div className="rounded-[2rem] border border-stone-100 bg-white p-8 shadow-sm">
          <CheckCircle2 className="text-green-600" size={40} />
          <h2 className="mt-4 text-2xl font-black text-stone-900">{t.successTitle}</h2>
          <p className="mt-2 text-sm text-stone-600">{t.successText.replace('{email}', placed.email)}</p>
          <div className="mt-6 rounded-2xl bg-stone-50 p-5">
            <div className="text-[10px] font-black uppercase tracking-widest text-stone-500">{t.pickupCode}</div>
            <div className="mt-1 flex items-center gap-3">
              <span className="font-mono text-3xl font-black tracking-[0.3em] text-stone-900">{placed.pickupCode}</span>
              <CopyButton value={placed.pickupCode} />
            </div>
            <p className="mt-2 text-xs text-stone-500">{t.pickupHint}</p>
          </div>
          <div className="mt-4 text-sm text-stone-700">
            {t.total}: <strong>{money(placed.total)}</strong> · {t.vs}: <strong className="font-mono">{placed.vs}</strong>
          </div>
          <button
            type="button"
            onClick={() => {
              sessionStorage.removeItem(ORDER_KEY);
              setPlaced(null);
            }}
            className="mt-6 rounded-xl border border-stone-200 px-4 py-3 text-[10px] font-black uppercase tracking-widest text-stone-700 hover:bg-stone-50"
          >
            {t.newOrder}
          </button>
        </div>
        <PaymentQrCard lang={lang} amount={placed.total} vs={placed.vs} message={placed.message} title={t.paymentTitle} />
      </div>
    );
  }

  const visible = (items || []).filter((i) => !category || i.category === category);
  const usedCategories = MERCH_CATEGORIES.filter((c) => (items || []).some((i) => i.category === c));

  return (
    <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_360px]">
      <div>
        {usedCategories.length > 1 && (
          <div className="mb-6 flex flex-wrap gap-2">
            {(['', ...usedCategories] as Array<'' | MerchCategory>).map((c) => (
              <button
                key={c || 'all'}
                type="button"
                onClick={() => setCategory(c)}
                className={`rounded-xl px-4 py-2 text-[10px] font-black uppercase tracking-widest transition ${category === c ? 'bg-green-600 text-white' : 'bg-white border border-stone-200 text-stone-600 hover:bg-stone-50'}`}
              >
                {c ? t[`cat_${c}`] : t.all}
              </button>
            ))}
          </div>
        )}

        {items === null && !loadError ? (
          <div className="flex items-center gap-2 text-sm text-stone-500"><Loader2 className="animate-spin" size={16} /> {t.loading}</div>
        ) : loadError ? (
          <p className="text-sm text-red-600">{t.loadError}</p>
        ) : !visible.length ? (
          <div className="rounded-[2rem] border border-stone-100 bg-white p-10 text-center text-stone-500"><ShoppingBag className="mx-auto mb-3" />{t.empty}</div>
        ) : (
          <div className="grid gap-6 sm:grid-cols-2">
            {visible.map((item) => {
              const vid = selected[item.id] || (item.variants.length === 1 ? item.variants[0].id : '');
              const v = item.variants.find((x) => x.id === vid);
              const soldOut = item.variants.every((x) => x.stock_qty < 1);
              const desc = en ? item.description_en || item.description_cs : item.description_cs;
              return (
                <article key={item.id} className="flex flex-col overflow-hidden rounded-[2rem] border border-stone-100 bg-white shadow-sm">
                  <div className="relative aspect-square bg-stone-100">
                    {item.image_url ? (
                      <Image src={item.image_url} alt={itemName(item)} fill sizes="(max-width: 640px) 100vw, 400px" className="object-cover" unoptimized />
                    ) : (
                      <ShoppingBag className="absolute inset-0 m-auto text-stone-300" size={64} />
                    )}
                  </div>
                  <div className="flex flex-1 flex-col p-6">
                    <h3 className="text-lg font-black text-stone-900">{itemName(item)}</h3>
                    <div className="mt-1 text-xl font-black text-green-700">{money(item.price_czk)}</div>
                    {desc ? <p className="mt-2 whitespace-pre-line text-sm text-stone-600">{desc}</p> : null}
                    <div className="mt-auto pt-4 space-y-3">
                      {item.variants.length > 1 || variantLabel(item.variants[0]) ? (
                        <select
                          aria-label={t.variant}
                          className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm"
                          value={vid}
                          onChange={(e) => setSelected((cur) => ({ ...cur, [item.id]: e.target.value }))}
                        >
                          {item.variants.length > 1 && <option value="">{t.chooseVariant}</option>}
                          {item.variants.map((x) => (
                            <option key={x.id} value={x.id} disabled={x.stock_qty < 1}>
                              {variantLabel(x) || '—'} · {x.stock_qty < 1 ? t.outOfStock : t.inStock.replace('{n}', String(x.stock_qty))}
                            </option>
                          ))}
                        </select>
                      ) : null}
                      <button
                        type="button"
                        disabled={soldOut || !v || v.stock_qty < 1}
                        onClick={() => addToCart(item)}
                        className="flex w-full items-center justify-center gap-2 rounded-xl bg-green-600 px-4 py-3 text-[10px] font-black uppercase tracking-widest text-white transition hover:bg-green-700 disabled:opacity-40"
                      >
                        <ShoppingCart size={14} /> {soldOut ? t.outOfStock : t.addToCart}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      <aside className="h-fit rounded-[2rem] border border-stone-100 bg-white p-6 shadow-sm lg:sticky lg:top-24">
        <h2 className="flex items-center gap-2 text-lg font-black text-stone-900"><ShoppingCart size={18} /> {t.cart}</h2>
        {flash && <p className="mt-2 text-xs font-bold text-green-700" role="status">{flash}</p>}
        {!cartLines.length ? (
          <p className="mt-4 text-sm text-stone-500">{t.cartEmpty}</p>
        ) : (
          <>
            <ul className="mt-4 space-y-3">
              {cartLines.map((l) => (
                <li key={l.variant_id} className="flex items-start gap-2 text-sm">
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-stone-900">{itemName(l.ref!.item)}</div>
                    {variantLabel(l.ref!.variant) ? <div className="text-xs text-stone-500">{variantLabel(l.ref!.variant)}</div> : null}
                    <div className="text-xs text-stone-500">{money(l.ref!.item.price_czk * l.qty)}</div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button type="button" aria-label="-" onClick={() => setQty(l.variant_id, l.qty - 1)} className="rounded-lg border border-stone-200 p-1"><Minus size={12} /></button>
                    <span className="w-6 text-center font-bold">{l.qty}</span>
                    <button type="button" aria-label="+" onClick={() => setQty(l.variant_id, l.qty + 1)} className="rounded-lg border border-stone-200 p-1"><Plus size={12} /></button>
                    <button type="button" aria-label={t.remove} onClick={() => setQty(l.variant_id, 0)} className="ml-1 text-red-500"><Trash2 size={14} /></button>
                  </div>
                </li>
              ))}
            </ul>
            <div className="mt-4 flex justify-between border-t border-stone-100 pt-4 text-base font-black">
              <span>{t.total}</span>
              <span>{money(payable)}</span>
            </div>
            {coupon ? <p className="mt-1 text-right text-xs font-bold text-green-700">{t.couponApplied}: −{money(coupon.discount)}</p> : null}
            <div className="mt-4 flex gap-2">
              <input maxLength={40} placeholder={t.couponPlaceholder} value={couponInput} onChange={(e) => { setCouponInput(e.target.value.toUpperCase()); setCoupon(null); }} className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm uppercase" />
              <button type="button" onClick={() => void applyCoupon()} className="rounded-xl border-2 border-stone-900 px-3 text-[10px] font-black uppercase tracking-widest">{t.couponApply}</button>
            </div>
            {couponError ? <p className="mt-1 text-xs font-bold text-red-600" role="alert">{couponError}</p> : null}
            {voucher ? <p className="mt-2 text-right text-xs font-bold text-green-700">{t.voucherApplied}: −{money(voucherUsed)} ({t.voucherBalance}: {money(voucher.balance)})</p> : null}
            <div className="mt-2 flex gap-2">
              <input maxLength={40} aria-label={t.voucherPlaceholder} placeholder={t.voucherPlaceholder} value={voucherInput} onChange={(e) => { setVoucherInput(e.target.value.toUpperCase()); setVoucher(null); }} className="w-full rounded-xl border border-stone-200 px-3 py-2 font-mono text-sm uppercase" />
              <button type="button" onClick={() => void applyVoucher()} className="rounded-xl border-2 border-stone-900 px-3 text-[10px] font-black uppercase tracking-widest">{t.voucherApply}</button>
            </div>
            {voucherError ? <p className="mt-1 text-xs font-bold text-red-600" role="alert">{voucherError}</p> : null}

            <form onSubmit={submit} className="mt-6 space-y-3">
              <h3 className="text-[10px] font-black uppercase tracking-widest text-stone-500">{t.checkout}</h3>
              {prefilled && <p className="text-xs text-stone-500">{t.loggedInHint}</p>}
              <input required minLength={2} maxLength={200} autoComplete="name" placeholder={t.name} value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm" />
              <input required type="email" maxLength={320} autoComplete="email" placeholder={t.email} value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm" />
              <textarea rows={2} maxLength={2000} placeholder={t.note} value={note} onChange={(e) => setNote(e.target.value)} className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm" />
              {error && <p className="text-xs font-bold text-red-600" role="alert">{error}</p>}
              <PrivacyNotice lang={lang} shop />
              <button type="submit" disabled={submitting} className="flex w-full items-center justify-center gap-2 rounded-xl bg-stone-900 px-4 py-3 text-[10px] font-black uppercase tracking-widest text-white transition hover:bg-black disabled:opacity-50">
                {submitting ? <Loader2 className="animate-spin" size={14} /> : null}
                {submitting ? t.submitting : t.submit}
              </button>
            </form>
          </>
        )}
      </aside>
    </div>
  );
}
