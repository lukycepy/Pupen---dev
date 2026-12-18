'use client';

/* eslint-disable @next/next/no-img-element -- obrázky produktů z veřejného bucketu */
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ShoppingCart, Trash2 } from 'lucide-react';
import Notice from '@/app/components/ui/Notice';
import { inputClass, labelClass, primaryButtonClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useAuth } from '@/app/context/AuthContext';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';
import { isPreorder, variantSlots, type OrderStatus, type Product, type Variant } from '@/lib/shop';
import { getSupabase } from '@/lib/supabase';

type Catalog = {
  open: boolean; closed_cs: string; closed_en: string; pickup_location: string; pickup_slots: string[]; isMember: boolean;
  events: { id: string; title_cs: string; title_en: string; starts_at: string; price_czk: number; price_member_czk: number | null }[];
  products: Product[]; variants: Pick<Variant, 'id' | 'product_id' | 'label' | 'stock'>[];
  designs: { id: string; title: string; image: string; votes: number; mine: boolean }[];
};
type Line = { product_id: string; qty: number; variants: string[]; amount?: number; recipient?: string; message?: string };
const CART_KEY = 'pupen_cart';
const card = 'space-y-3 rounded-2xl border-2 border-black p-5 dark:border-white';

async function authHeader(): Promise<Record<string, string>> {
  const { data } = await getSupabase().auth.getSession();
  return data.session ? { Authorization: `Bearer ${data.session.access_token}` } : {};
}

export default function Store() {
  const t = useDictionary().shopPage;
  const lang = useLang();
  const router = useRouter();
  const client = useQueryClient();
  const { user } = useAuth();
  const [cart, setCart] = useState<Line[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [now] = useState(() => Date.now());
  const [tickets, setTickets] = useState<string[]>([]);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(CART_KEY) ?? '[]');
      // Košík se čte až v prohlížeči, ať nevznikne rozdíl proti serveru.
      if (Array.isArray(saved)) setCart(saved);
    } catch {
      /* poškozený košík se zahodí */
    }
  }, []);
  const update = (next: Line[]) => {
    setCart(next);
    localStorage.setItem(CART_KEY, JSON.stringify(next));
  };

  const catalog = useQuery({
    queryKey: ['shop', user?.id ?? ''],
    queryFn: async () => {
      const res = await fetch('/api/shop', { headers: await authHeader() });
      if (!res.ok) throw new Error(String(res.status));
      return (await res.json()) as Catalog;
    },
  });
  const mine = useQuery({ queryKey: ['shop', 'my', user?.id], enabled: !!user, queryFn: () => authFetch<{ items: { number: number; token: string; status: OrderStatus; total: number; created_at: string }[] }>('/api/shop/my') });

  if (catalog.isPending) return <p className="text-sm font-bold">{t.loading}</p>;
  if (catalog.isError) return <Notice tone="error">{t.errors.generic}</Notice>;
  const data = catalog.data;
  const name = (p: Product) => (lang === 'en' ? p.name_en || p.name_cs : p.name_cs);
  const price = (p: Product) => (data.isMember && p.member_price_czk !== null ? p.member_price_czk : p.price_czk);
  const byId = new Map(data.products.map((p) => [p.id, p]));
  const lines = cart.filter((l) => byId.has(l.product_id));
  const subtotal = lines.reduce((s, l) => s + (l.amount ?? price(byId.get(l.product_id)!)) * l.qty, 0);
  const soldOut = (p: Product) => !isPreorder(p, now) && variantSlots(p).some((slot) => !data.variants.some((v) => v.product_id === slot.product_id && v.stock >= slot.qty));

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = (k: string) => String(f.get(k) ?? '').trim() || undefined;
    setBusy(true);
    setError('');
    const res = await fetch('/api/shop', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
      body: JSON.stringify({ name: text('name'), email: text('email'), payment: text('payment'), note: text('note'), pickup_slot: text('pickup_slot'), coupon: text('coupon'), voucher: text('voucher'), website: String(f.get('website') ?? ''), tip: Number(f.get('tip') ? 50 : 0), terms: f.get('terms') === 'on', items: lines, tickets, lang }),
    }).catch(() => null);
    setBusy(false);
    if (res?.ok) {
      const { token, missed } = (await res.json()) as { token: string; missed?: number };
      update([]);
      router.push(`/${lang}/eshop/objednavka/${token}${missed ? `?missed=${missed}` : ''}`);
      return;
    }
    const code = ((await res?.json().catch(() => null)) as { error?: string } | null)?.error ?? 'generic';
    setError((t.errors as Record<string, string>)[code] ?? t.errors.generic);
  };

  const vote = async (design_id: string, value: boolean) => {
    await authFetch('/api/shop/designs', { method: 'POST', body: JSON.stringify({ design_id, vote: value }) }).catch(() => setError(t.errors.generic));
    void client.invalidateQueries({ queryKey: ['shop'] });
  };

  return (
    <div className="space-y-8">
      {!data.open ? <Notice tone="info">{(lang === 'en' ? data.closed_en || data.closed_cs : data.closed_cs) || t.closed}</Notice> : null}
      {data.open && !data.products.length ? <Notice tone="info">{t.empty}</Notice> : null}

      {data.open ? (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data.products.map((p) => (
            <li key={p.id} className={card}>
              {p.images[0] ? <img decoding="async" loading="lazy" src={p.images[0]} alt={name(p)} className="aspect-square w-full rounded-xl border-2 border-black object-cover dark:border-white" /> : null}
              <p className="flex flex-wrap gap-1 text-[10px] font-black uppercase tracking-widest text-green-700 dark:text-green-400">
                {p.labels.map((l) => <span key={l}>{t.labels[l as keyof typeof t.labels]}</span>)}
                {soldOut(p) ? <span>{t.soldOut}</span> : null}
                {isPreorder(p, now) ? <span>{fmt(t.preorder, { wave: p.preorder_wave })}</span> : null}
              </p>
              <h2 className="text-lg font-extrabold">{name(p)}</h2>
              {p.category !== 'voucher' ? <p className="font-bold">{price(p)} Kč{data.isMember && p.member_price_czk !== null ? ` · ${t.memberPrice}` : ''}</p> : null}
              {p.labels.includes('limited') && !isPreorder(p, now) && variantSlots(p).length === 1 ? (
                <p className="text-xs font-bold">{fmt(t.left, { n: data.variants.filter((v) => v.product_id === p.id).reduce((s, v) => s + v.stock, 0) })}</p>
              ) : null}
              {p.limited_until ? <p className="text-xs font-bold">{Date.parse(p.limited_until) > now ? fmt(t.until, { date: new Date(p.limited_until).toLocaleString(lang === 'en' ? 'en-GB' : 'cs-CZ', { timeZone: 'Europe/Prague' }) }) : t.ended}</p> : null}
              <button type="button" className={smallButtonClass} aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)}>{t.detail}</button>
              {open === p.id ? <Detail product={p} data={data} now={now} onAdd={(line) => update([...cart, line])} onOpen={setOpen} price={price} /> : null}
            </li>
          ))}
        </ul>
      ) : null}

      {data.open && lines.length ? (
        <section className={card} aria-label={t.cart}>
          <h2 className="flex items-center gap-2 text-xl font-extrabold"><ShoppingCart size={20} aria-hidden="true" />{t.cart}</h2>
          <ul className="space-y-1">
            {lines.map((l, i) => (
              <li key={i} className="flex flex-wrap items-center justify-between gap-2 text-sm font-bold">
                {l.qty}× {name(byId.get(l.product_id)!)} {l.variants.map((v) => data.variants.find((x) => x.id === v)?.label).join(', ')}
                <span className="flex items-center gap-2">
                  {(l.amount ?? price(byId.get(l.product_id)!)) * l.qty} Kč
                  <button type="button" aria-label={t.remove} className={smallButtonClass} onClick={() => update(cart.filter((x) => x !== l))}><Trash2 size={14} aria-hidden="true" /></button>
                </span>
              </li>
            ))}
          </ul>
          <p className="font-extrabold">{fmt(t.subtotal, { total: subtotal })}</p>
          {data.products.filter((p) => lines.some((l) => byId.get(l.product_id)!.related.includes(p.id)) && !lines.some((l) => l.product_id === p.id)).map((p) => (
            <button key={p.id} type="button" className={smallButtonClass} onClick={() => setOpen(p.id)}>{fmt(t.goesWith, { name: name(p) })}</button>
          ))}
          <form onSubmit={submit} className="space-y-3">
            {data.events.length ? (
              <fieldset className="space-y-1 text-sm font-bold">
                <legend>{t.addTickets}</legend>
                {data.events.map((ev) => (
                  <label key={ev.id} className="flex items-center gap-2">
                    <input type="checkbox" className="h-5 w-5" checked={tickets.includes(ev.id)} onChange={(e) => setTickets(e.target.checked ? [...tickets, ev.id].slice(0, 5) : tickets.filter((x) => x !== ev.id))} />
                    {lang === 'en' ? ev.title_en || ev.title_cs : ev.title_cs} · {new Date(ev.starts_at).toLocaleDateString(lang === 'en' ? 'en-GB' : 'cs-CZ', { timeZone: 'Europe/Prague' })} · {data.isMember && ev.price_member_czk !== null ? ev.price_member_czk : ev.price_czk} Kč
                  </label>
                ))}
                <p className="text-xs font-medium">{t.ticketsHint}</p>
              </fieldset>
            ) : null}
            <label className={labelClass}>{t.name}<input name="name" required minLength={2} maxLength={120} autoComplete="name" className={inputClass} /></label>
            <label className={labelClass}>{t.email}<input name="email" type="email" required maxLength={200} defaultValue={user?.email ?? ''} autoComplete="email" className={inputClass} /></label>
            <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />
            <p className="text-sm font-bold">{fmt(t.pickup, { place: data.pickup_location })}</p>
            {data.pickup_slots.length ? (
              <label className={labelClass}>{t.slot}<select name="pickup_slot" className={inputClass}>{data.pickup_slots.map((s) => <option key={s}>{s}</option>)}</select></label>
            ) : null}
            <label className={labelClass}>{t.payment}<select name="payment" className={inputClass}><option value="qr">{t.payments.qr}</option><option value="cash">{t.payments.cash}</option></select></label>
            <label className={labelClass}>{t.coupon}<input name="coupon" maxLength={30} className={inputClass} /></label>
            <label className={labelClass}>{t.voucher}<input name="voucher" maxLength={30} className={inputClass} /></label>
            <label className={labelClass}>{t.note}<input name="note" maxLength={500} className={inputClass} /></label>
            <label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" name="tip" className="h-5 w-5" />{t.tip}</label>
            <label className="flex items-center gap-2 text-sm font-bold">
              <input type="checkbox" name="terms" required className="h-5 w-5" />
              <span>{t.agree} <Link href={`/${lang}/eshop/podminky`} className="underline">{t.termsLink}</Link></span>
            </label>
            {error ? <Notice tone="error">{error}</Notice> : null}
            <button type="submit" className={primaryButtonClass} disabled={busy}>{t.order}</button>
          </form>
        </section>
      ) : null}

      {data.designs.length ? (
        <section className="space-y-3">
          <h2 className="text-xl font-extrabold">{t.designsTitle}</h2>
          <ul className="grid gap-4 sm:grid-cols-3">
            {data.designs.map((d) => (
              <li key={d.id} className={card}>
                {d.image ? <img decoding="async" loading="lazy" src={d.image} alt={d.title} className="aspect-square w-full rounded-xl object-cover" /> : null}
                <p className="font-bold">{d.title} · {fmt(t.votes, { n: d.votes })}</p>
                {user ? <button type="button" aria-pressed={d.mine} className={smallButtonClass} onClick={() => void vote(d.id, !d.mine)}>{d.mine ? t.voted : t.vote}</button> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {mine.data?.items.length ? (
        <section className="space-y-2">
          <h2 className="text-xl font-extrabold">{t.myOrders}</h2>
          {mine.data.items.map((o) => (
            <Link key={o.token} href={`/${lang}/eshop/objednavka/${o.token}`} className="block rounded-xl border-2 border-black p-3 text-sm font-bold hover:border-green-600 dark:border-white">
              #{o.number} · {t.statuses[o.status]} · {o.total} Kč · {new Date(o.created_at).toLocaleDateString(lang === 'en' ? 'en-GB' : 'cs-CZ', { timeZone: 'Europe/Prague' })}
            </Link>
          ))}
        </section>
      ) : null}
    </div>
  );
}

function Detail({ product: p, data, now, onAdd, onOpen, price }: { product: Product; data: Catalog; now: number; onAdd: (l: Line) => void; onOpen: (id: string) => void; price: (p: Product) => number }) {
  const t = useDictionary().shopPage;
  const lang = useLang();
  const slots = variantSlots(p);
  const [picked, setPicked] = useState<string[]>(() => slots.map(() => ''));
  const [qty, setQty] = useState(1);
  const [amount, setAmount] = useState(500);
  const [recipient, setRecipient] = useState('');
  const [message, setMessage] = useState('');
  const [watchEmail, setWatchEmail] = useState('');
  const [watched, setWatched] = useState(false);
  const preorder = isPreorder(p, now);
  const blocked = (p.members_only && !data.isMember) || (!!p.limited_until && Date.parse(p.limited_until) < now);
  const description = lang === 'en' ? p.description_en || p.description_cs : p.description_cs;
  const guide = lang === 'en' ? p.size_guide_en || p.size_guide_cs : p.size_guide_cs;
  const watch = async (variant_id: string) => {
    const res = await fetch('/api/shop/watch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ variant_id, email: watchEmail }) });
    if (res.ok) setWatched(true);
  };
  return (
    <div className="space-y-3 border-t-2 border-black pt-3 dark:border-white">
      {p.images.slice(1).map((src) => <img decoding="async" loading="lazy" key={src} src={src} alt="" className="w-full rounded-xl" />)}
      {description ? <p className="whitespace-pre-line text-sm font-medium">{description}</p> : null}
      {guide ? (
        <details className="text-sm"><summary className="cursor-pointer font-bold">{t.sizeGuide}</summary><p className="whitespace-pre-line font-medium">{guide}</p></details>
      ) : null}
      {slots.map((slot, i) => {
        const options = data.variants.filter((v) => v.product_id === slot.product_id);
        const chosen = options.find((v) => v.id === picked[i]);
        return (
          <div key={i} className="space-y-2">
            <label className={labelClass}>
              {data.products.find((x) => x.id === slot.product_id)?.[lang === 'en' ? 'name_en' : 'name_cs'] || t.variant}
              <select value={picked[i]} onChange={(e) => { setPicked(picked.map((v, n) => (n === i ? e.target.value : v))); setWatched(false); }} className={inputClass}>
                <option value="">—</option>
                {options.map((v) => <option key={v.id} value={v.id}>{v.label}{!preorder && v.stock < slot.qty ? ` (${t.soldOut})` : ''}</option>)}
              </select>
            </label>
            {chosen && !preorder && chosen.stock < slot.qty ? (
              watched ? <Notice tone="success">{t.watching}</Notice> : (
                <div className="space-y-2">
                  <input type="email" aria-label={t.email} placeholder={t.email} value={watchEmail} onChange={(e) => setWatchEmail(e.target.value)} className={inputClass} />
                  <button type="button" className={smallButtonClass} disabled={!watchEmail.includes('@')} onClick={() => void watch(chosen.id)}>{t.watch}</button>
                </div>
              )
            ) : null}
          </div>
        );
      })}
      {p.category === 'voucher' ? (
        <>
          <label className={labelClass}>{t.amount}<input type="number" min={100} max={5000} step={50} value={amount} onChange={(e) => setAmount(Number(e.target.value))} className={inputClass} /></label>
          <label className={labelClass}>{t.recipient}<input value={recipient} maxLength={120} onChange={(e) => setRecipient(e.target.value)} className={inputClass} /></label>
          <label className={labelClass}>{t.message}<textarea value={message} maxLength={500} onChange={(e) => setMessage(e.target.value)} className={inputClass} /></label>
        </>
      ) : null}
      <label className={labelClass}>{t.qty}<input type="number" min={1} max={20} value={qty} onChange={(e) => setQty(Math.max(1, Math.min(20, Math.floor(Number(e.target.value) || 1))))} className={inputClass} /></label>
      {p.members_only && !data.isMember ? <Notice tone="info">{t.membersOnly}</Notice> : null}
      <button
        type="button"
        className={primaryButtonClass}
        disabled={blocked || slots.some((slot, i) => !data.variants.some((v) => v.id === picked[i] && (preorder || v.stock >= slot.qty * qty))) || (p.category === 'voucher' && !(amount >= 100 && amount <= 5000))}
        onClick={() => onAdd({ product_id: p.id, qty, variants: picked, ...(p.category === 'voucher' ? { amount, recipient, message } : {}) })}
      >
        {t.addToCart} · {(p.category === 'voucher' ? amount : price(p)) * qty} Kč
      </button>
      {data.products.filter((x) => p.related.includes(x.id)).map((x) => (
        <button key={x.id} type="button" className={smallButtonClass} onClick={() => onOpen(x.id)}>{fmt(t.goesWith, { name: lang === 'en' ? x.name_en || x.name_cs : x.name_cs })}</button>
      ))}
    </div>
  );
}
