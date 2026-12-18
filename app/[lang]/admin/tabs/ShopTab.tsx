'use client';

import PaymentsPanel from './PaymentsPanel';
import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';
import { csvCell } from '@/lib/inventory';
import { SHOP_CATEGORIES, SHOP_LABELS, waveSummary, type Order, type OrderStatus, type Product, type ShopConfig, type Variant } from '@/lib/shop';
import { getSupabase } from '@/lib/supabase';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { EditorCard, ImageField, StatusPill, fromLocalInput, toLocalInput } from './editor';
import FinForm, { type Field, type Values } from './FinForm';
import { LoadError, Loading, formatDateTime } from './shared';

type Code = { code: string; kind: 'percent' | 'fixed' | 'voucher'; value: number; balance: number; uses: number; max_uses: number | null; active: boolean };
type Design = { id: string; title: string; image: string; active: boolean };
type Data = { products: Product[]; variants: Variant[]; orders: Order[]; hourValue: number; codes: Code[]; designs: Design[]; inventory: { id: string; name: string; quantity: number }[]; accounts: { id: string; name: string }[]; watchers: string[]; config: ShopConfig };
const SECTIONS = ['orders', 'products', 'codes', 'settings'] as const;
const box = 'space-y-2 rounded-xl border-2 border-black p-3 text-sm font-medium text-black dark:border-white dark:text-white';
const line = 'flex flex-wrap items-center justify-between gap-2';

export default function ShopTab({ canEdit }: { canEdit: boolean }) {
  const t = useDictionary().admin.shop;
  const lang = useLang();
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const client = useQueryClient();
  const [section, setSection] = useState<(typeof SECTIONS)[number]>('orders');
  const query = useQuery({ queryKey: ['admin', 'shop'], queryFn: () => authFetch<Data>('/api/admin/shop') });
  const mutation = useMutation({
    mutationFn: (body: unknown) => authFetch<{ codes?: string[] }>('/api/admin/shop', { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: () => {
      showToast(t.saved, 'success');
      void client.invalidateQueries({ queryKey: ['admin', 'shop'] });
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  const props = { data: query.data, canEdit, busy: mutation.isPending, post: (body: unknown, done?: () => void) => mutation.mutate(body, { onSuccess: done }) };
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        {SECTIONS.map((s) => (
          <button key={s} type="button" aria-pressed={section === s} className={`${smallButtonClass} ${section === s ? 'ring-2 ring-green-500' : ''}`} onClick={() => setSection(s)}>{t.sections[s]}</button>
        ))}
        {canEdit ? <Link href={`/${lang}/admin/eshop/pokladna`} className={smallButtonClass}>{t.pos}</Link> : null}
      </div>
      {!query.data.config.open ? <StatusPill tone="amber">{t.closedPill}</StatusPill> : null}
      {section === 'orders' ? <Orders {...props} /> : null}
      {section === 'products' ? <Products {...props} /> : null}
      {section === 'codes' ? <Codes {...props} /> : null}
      {section === 'settings' ? <Settings {...props} /> : null}
      {section === 'settings' ? <PaymentsPanel canEdit={props.canEdit} /> : null}
    </div>
  );
}

type Props = { data: Data; canEdit: boolean; busy: boolean; post: (body: unknown, done?: () => void) => void };

function saveCsv(name: string, rows: (string | number)[][]) {
  const url = URL.createObjectURL(new Blob(['﻿' + rows.map((r) => r.map(csvCell).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function Orders({ data, canEdit, busy, post }: Props) {
  const t = useDictionary().admin.shop;
  const statuses = useDictionary().shopPage.statuses;
  const lang = useLang();
  // QR z objednávky otevře správu rovnou s jejím číslem (SHP-013).
  const [filter, setFilter] = useState(() => (typeof window === 'undefined' ? '' : (new URLSearchParams(window.location.search).get('order') ?? '')));
  const waves = [...new Set(data.orders.flatMap((o) => o.items.map((i) => i.preorder_wave)).filter(Boolean))];
  const rows = data.orders.filter((o) => !filter || String(o.number) === filter || `${o.name} ${o.email} ${o.vs}`.toLowerCase().includes(filter.toLowerCase()));
  const next = (o: Order): OrderStatus[] => {
    if (o.status === 'new') return o.payment === 'cash' ? ['ready', 'issued', 'cancelled'] : ['paid', 'cancelled'];
    if (o.status === 'paid') return ['ready', 'issued', 'cancelled'];
    return o.status === 'ready' ? ['issued', 'cancelled'] : [];
  };
  return (
    <>
      {waves.length ? (
        <EditorCard title={t.waves}>
          {waves.map((w) => (
            <div key={w} className={box}>
              <p className="font-extrabold">{w}</p>
              {waveSummary(data.orders, w).map(([label, n]) => <p key={label}>{n}× {label}</p>)}
              <button type="button" className={smallButtonClass} onClick={() => saveCsv(`vlna-${w}.csv`, waveSummary(data.orders, w))}>CSV</button>
            </div>
          ))}
        </EditorCard>
      ) : null}
      <EditorCard title={t.sections.orders}>
        <input aria-label={t.search} placeholder={t.search} value={filter} onChange={(e) => setFilter(e.target.value)} className="w-full rounded-xl border-2 border-black bg-white px-3 py-2 text-sm dark:border-white dark:bg-black" />
        {rows.length ? null : <p className="text-sm">{t.nothing}</p>}
        {rows.slice(0, 100).map((o) => (
          <div key={o.id} className={box}>
            <p className={line}>
              <span className="font-extrabold">#{o.number} · {o.name} · {formatDateTime(o.created_at, lang)} {o.channel === 'pos' ? `· ${t.pos}` : ''}</span>
              <span className="flex items-center gap-2"><strong>{o.total} Kč</strong><StatusPill tone={o.status === 'issued' ? 'green' : o.status === 'cancelled' ? 'neutral' : 'amber'}>{statuses[o.status]}</StatusPill></span>
            </p>
            <p>VS {o.vs} · {o.payment} · {o.pickup_slot} {o.note ? `· „${o.note}“` : ''}</p>
            {o.items.map((i) => (
              <div key={i.id} className="flex flex-wrap items-center gap-2">
                {i.qty}× {i.name} {i.components.map((c) => c.label).join(', ')} {i.returned ? fmt(t.returned, { n: i.returned }) : ''}
                {canEdit && o.status === 'issued' && i.components.length === 1 && i.returned < i.qty ? (
                  <select
                    aria-label={t.returnItem}
                    value=""
                    onChange={(e) => e.target.value && post({ action: 'return', id: o.id, item_id: i.id, qty: 1, new_variant: e.target.value === 'back' ? null : e.target.value })}
                    className="rounded-xl border-2 border-black bg-white px-2 text-xs dark:border-white dark:bg-black"
                  >
                    <option value="">{t.returnItem}</option>
                    <option value="back">{t.returnOnly}</option>
                    {data.variants.filter((v) => v.product_id === i.product_id && v.id !== i.components[0].variant_id && v.stock > 0).map((v) => <option key={v.id} value={v.id}>{fmt(t.exchangeFor, { label: v.label })}</option>)}
                  </select>
                ) : null}
              </div>
            ))}
            {o.internal_note ? <p className="italic">{o.internal_note}</p> : null}
            {o.log.length ? <details><summary className="cursor-pointer">{t.log}</summary>{o.log.map((l, n) => <p key={n} className="text-xs">{formatDateTime(l.at, lang)} {l.text}</p>)}</details> : null}
            {canEdit ? (
              <div className="flex flex-wrap gap-2">
                {next(o).map((s) => (
                  <button key={s} type="button" className={smallButtonClass} disabled={busy} onClick={() => (s !== 'cancelled' || window.confirm(t.cancelConfirm)) && post({ action: 'order', id: o.id, to: s })}>{t.actions[s as keyof typeof t.actions]}</button>
                ))}
                <button type="button" className={smallButtonClass} onClick={() => { const text = window.prompt(t.internalNote, o.internal_note); if (text !== null) post({ action: 'order_note', id: o.id, internal_note: text }); }}>{t.internalNote}</button>
                <Link href={`/${lang}/eshop/objednavka/${o.token}`} className={smallButtonClass}>{t.receipt}</Link>
              </div>
            ) : null}
          </div>
        ))}
      </EditorCard>
    </>
  );
}

const EMPTY_PRODUCT: Product = {
  id: '', slug: '', category: 'accessory', name_cs: '', name_en: '', description_cs: '', description_en: '', size_guide_cs: '', size_guide_en: '', price_czk: 0, member_price_czk: null,
  images: [], labels: [], members_only: false, preorder_wave: '', preorder_until: null, limited_until: null, related: [], bundle_items: [], digital_path: null, active: false,
};

function Products({ data, canEdit, busy, post }: Props) {
  const t = useDictionary().admin.shop;
  const { showToast } = useToast();
  const [edit, setEdit] = useState<Product | null>(null);
  const [variant, setVariant] = useState<{ id?: string; values: Values } | null>(null);
  const set = <K extends keyof Product>(k: K, v: Product[K]) => setEdit((p) => (p ? { ...p, [k]: v } : p));
  const fields: Field[] = [
    { key: 'label', label: t.variantLabel },
    { key: 'stock', label: t.stock, type: 'number' },
    { key: 'min_stock', label: t.minStock, type: 'number' },
    { key: 'inv_item_id', label: t.linked, type: 'select', options: [{ value: '', label: '—' }, ...data.inventory.map((i) => ({ value: i.id, label: `${i.name} (${i.quantity})` }))] },
    { key: 'sort', label: t.sort, type: 'number' },
    { key: 'active', label: t.active, type: 'check' },
  ];
  const input = (label: string, value: string, onChange: (v: string) => void, type = 'text') => (
    <label className="block text-xs font-black uppercase text-black dark:text-white">{label}<input type={type} value={value} onChange={(e) => onChange(e.target.value)} className="mt-1 w-full rounded-xl border-2 border-black bg-white px-3 py-2 text-sm font-medium normal-case dark:border-white dark:bg-black" /></label>
  );
  const area = (label: string, value: string, onChange: (v: string) => void) => (
    <label className="block text-xs font-black uppercase text-black dark:text-white">{label}<textarea rows={3} value={value} onChange={(e) => onChange(e.target.value)} className="mt-1 w-full rounded-xl border-2 border-black bg-white px-3 py-2 text-sm font-medium normal-case dark:border-white dark:bg-black" /></label>
  );
  const check = (label: string, checked: boolean, onChange: (v: boolean) => void) => (
    <label key={label} className="flex items-center gap-2 text-sm font-bold text-black dark:text-white"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-5 w-5" />{label}</label>
  );
  const uploadDigital = async (id: string, file?: File) => {
    if (!file) return;
    const body = new FormData();
    body.set('product_id', id);
    body.set('file', file);
    const { data: auth } = await getSupabase().auth.getSession();
    const res = await fetch('/api/admin/shop/digital', { method: 'POST', headers: { Authorization: `Bearer ${auth.session?.access_token ?? ''}` }, body });
    showToast(res.ok ? t.saved : t.uploadError, res.ok ? 'success' : 'error');
  };

  if (edit) {
    const save = () => {
      const { id, digital_path: _digital, ...row } = edit;
      void _digital;
      const { created_at: _created, ...clean } = row as typeof row & { created_at?: string };
      void _created;
      post({ action: 'product', id: id || undefined, row: clean }, () => setEdit(null));
    };
    const others = data.products.filter((p) => p.id !== edit.id);
    return (
      <EditorCard title={edit.name_cs || t.newProduct}>
        {input(t.nameCs, edit.name_cs, (v) => set('name_cs', v))}
        {input(t.nameEn, edit.name_en, (v) => set('name_en', v))}
        {input(t.slug, edit.slug, (v) => set('slug', v.toLowerCase().replace(/[^a-z0-9-]/g, '')))}
        <label className="block text-xs font-black uppercase text-black dark:text-white">{t.category}
          <select value={edit.category} onChange={(e) => set('category', e.target.value as Product['category'])} className="mt-1 w-full rounded-xl border-2 border-black bg-white px-3 py-2 text-sm dark:border-white dark:bg-black">
            {SHOP_CATEGORIES.map((c) => <option key={c} value={c}>{t.categories[c]}</option>)}
          </select>
        </label>
        {input(t.price, String(edit.price_czk), (v) => set('price_czk', Math.max(0, Math.floor(Number(v) || 0))), 'number')}
        {input(t.memberPrice, edit.member_price_czk === null ? '' : String(edit.member_price_czk), (v) => set('member_price_czk', v === '' ? null : Math.max(0, Math.floor(Number(v)))), 'number')}
        {area(t.descriptionCs, edit.description_cs, (v) => set('description_cs', v))}
        {area(t.descriptionEn, edit.description_en, (v) => set('description_en', v))}
        {area(t.sizeCs, edit.size_guide_cs, (v) => set('size_guide_cs', v))}
        {area(t.sizeEn, edit.size_guide_en, (v) => set('size_guide_en', v))}
        {edit.images.map((src, i) => <ImageField key={src} module="shop" label={`${t.image} ${i + 1}`} value={src} onChange={(url) => set('images', url ? edit.images.map((x, n) => (n === i ? url : x)) : edit.images.filter((_, n) => n !== i))} />)}
        {edit.images.length < 8 ? <ImageField key={`new-${edit.images.length}`} module="shop" label={t.addImage} value={null} onChange={(url) => url && set('images', [...edit.images, url])} /> : null}
        <div className="flex flex-wrap gap-3">{SHOP_LABELS.map((l) => check(t.labels[l], edit.labels.includes(l), (on) => set('labels', on ? [...edit.labels, l] : edit.labels.filter((x) => x !== l))))}</div>
        {check(t.membersOnly, edit.members_only, (v) => set('members_only', v))}
        {input(t.wave, edit.preorder_wave, (v) => set('preorder_wave', v))}
        {input(t.waveUntil, toLocalInput(edit.preorder_until), (v) => set('preorder_until', fromLocalInput(v)), 'datetime-local')}
        {input(t.limitedUntil, toLocalInput(edit.limited_until), (v) => set('limited_until', fromLocalInput(v)), 'datetime-local')}
        <fieldset className={box}><legend className="font-extrabold">{t.related}</legend>{others.map((p) => check(p.name_cs, edit.related.includes(p.id), (on) => set('related', on ? [...edit.related, p.id] : edit.related.filter((x) => x !== p.id))))}</fieldset>
        {edit.category === 'bundle' ? (
          <fieldset className={box}><legend className="font-extrabold">{t.bundle}</legend>
            {others.filter((p) => p.category === 'clothing' || p.category === 'accessory').map((p) => check(p.name_cs, edit.bundle_items.some((b) => b.product_id === p.id), (on) => set('bundle_items', on ? [...edit.bundle_items, { product_id: p.id, qty: 1 }] : edit.bundle_items.filter((b) => b.product_id !== p.id))))}
          </fieldset>
        ) : null}
        {edit.category === 'digital' && edit.id ? <label className="block text-sm font-bold text-black dark:text-white">{t.digitalFile} {edit.digital_path ? '✓' : ''}<input type="file" accept=".pdf,.epub,.zip" onChange={(e) => void uploadDigital(edit.id, e.target.files?.[0])} /></label> : null}
        {check(t.active, edit.active, (v) => set('active', v))}
        <div className="flex gap-2">
          <button type="button" className={smallButtonClass} disabled={busy || !edit.name_cs || edit.slug.length < 2} onClick={save}>{t.save}</button>
          <button type="button" className={smallButtonClass} onClick={() => setEdit(null)}>{t.cancel}</button>
        </div>
      </EditorCard>
    );
  }

  return (
    <EditorCard title={t.sections.products}>
      {canEdit ? <button type="button" className={smallButtonClass} onClick={() => setEdit(EMPTY_PRODUCT)}>{t.newProduct}</button> : null}
      {data.products.filter((p) => !p.deleted_at).map((p) => (
        <div key={p.id} className={box}>
          <p className={line}>
            <span className="font-extrabold">{p.name_cs} · {p.price_czk} Kč</span>
            <span className="flex gap-2">
              <StatusPill tone={p.active ? 'green' : 'neutral'}>{p.active ? t.active : t.hidden}</StatusPill>
              {canEdit ? <button type="button" className={smallButtonClass} onClick={() => setEdit(p)}>{t.edit}</button> : null}
              {canEdit ? <button type="button" className={smallButtonClass} disabled={busy} onClick={() => { if (window.confirm(fmt(t.trashConfirm, { name: p.name_cs }))) post({ action: 'product_trash', id: p.id }); }}>{t.trash}</button> : null}
            </span>
          </p>
          {p.category === 'clothing' || p.category === 'accessory' ? (
            <>
              {data.variants.filter((v) => v.product_id === p.id).map((v) => (
                <p key={v.id} className={line}>
                  <span>{v.label}: {v.stock}× {v.inv_item_id ? `(${t.fromStorage})` : ''} {data.watchers.filter((w) => w === v.id).length ? fmt(t.watchers, { n: data.watchers.filter((w) => w === v.id).length }) : ''}</span>
                  <span className="flex gap-2">
                    {v.stock < v.min_stock ? <StatusPill tone="red">{t.low}</StatusPill> : null}
                    {canEdit ? <button type="button" className={smallButtonClass} onClick={() => setVariant({ id: v.id, values: { product_id: p.id, label: v.label, stock: v.stock, min_stock: v.min_stock, inv_item_id: v.inv_item_id, sort: v.sort, active: v.active } })}>{t.edit}</button> : null}
                  </span>
                </p>
              ))}
              {canEdit ? (
                variant?.values.product_id === p.id ? (
                  <FinForm key={variant.id ?? 'new'} busy={busy} submit={t.save} cancel={t.cancel} onCancel={() => setVariant(null)} fields={fields} initial={variant.values} onSubmit={({ product_id, ...row }) => post({ action: 'variant', id: variant.id, row: { ...row, product_id, stock: Number(row.stock) || 0, min_stock: Number(row.min_stock) || 0, sort: Number(row.sort) || 0 } }, () => setVariant(null))} />
                ) : (
                  <button type="button" className={smallButtonClass} onClick={() => setVariant({ values: { product_id: p.id, label: '', stock: 0, min_stock: 0, inv_item_id: null, sort: 0, active: true } })}>{t.addVariant}</button>
                )
              ) : null}
            </>
          ) : null}
        </div>
      ))}
      {data.products.some((p) => p.deleted_at) ? (
        <div className={box}>
          <p className="font-extrabold">{t.trashTitle}</p>
          {data.products.filter((p) => p.deleted_at).map((p) => (
            <p key={p.id} className={line}>
              <span>{p.name_cs}</span>
              {canEdit ? <button type="button" className={smallButtonClass} disabled={busy} onClick={() => post({ action: 'product_restore', id: p.id })}>{t.restore}</button> : null}
            </p>
          ))}
        </div>
      ) : null}
    </EditorCard>
  );
}

function Codes({ data, canEdit, busy, post }: Props) {
  const t = useDictionary().admin.shop;
  const [design, setDesign] = useState<{ id?: string; title: string; image: string; active: boolean } | null>(null);
  return (
    <>
      <EditorCard title={t.sections.codes}>
        {canEdit ? (
          <>
            <FinForm
              busy={busy}
              submit={t.saveCoupon}
              initial={{ code: '', kind: 'percent', value: 10, max_uses: '', valid_until: null, active: true }}
              fields={[{ key: 'code', label: t.code }, { key: 'kind', label: t.codeKind, type: 'select', options: [{ value: 'percent', label: t.kinds.percent }, { value: 'fixed', label: t.kinds.fixed }] }, { key: 'value', label: t.value, type: 'number' }, { key: 'max_uses', label: t.maxUses, type: 'number' }, { key: 'valid_until', label: t.validUntil, type: 'date' }, { key: 'active', label: t.active, type: 'check' }]}
              onSubmit={(v, reset) => post({ action: 'code', code: String(v.code).trim().toUpperCase(), row: { kind: v.kind, value: Number(v.value), max_uses: v.max_uses ? Number(v.max_uses) : null, valid_from: null, valid_until: v.valid_until ? `${v.valid_until}T23:59:59+01:00` : null, active: v.active } }, reset)}
            />
            <FinForm
              busy={busy}
              submit={t.generate}
              initial={{ count: 10, value: 200, valid_until: null }}
              fields={[{ key: 'count', label: t.count, type: 'number' }, { key: 'value', label: t.value, type: 'number' }, { key: 'valid_until', label: t.validUntil, type: 'date' }]}
              onSubmit={(v) => post({ action: 'vouchers', count: Number(v.count), value: Number(v.value), valid_until: v.valid_until ? `${v.valid_until}T23:59:59+01:00` : null })}
            />
            <button type="button" className={smallButtonClass} onClick={() => saveCsv('poukazy.csv', data.codes.filter((c) => c.kind === 'voucher').map((c) => [c.code, c.value, c.balance]))}>{t.exportVouchers}</button>
          </>
        ) : null}
        {data.codes.map((c) => (
          <p key={c.code} className={`${box} ${line}`}>
            <span className="font-mono">{c.code} · {t.kinds[c.kind]} {c.value}{c.kind === 'percent' ? ' %' : ' Kč'}{c.kind === 'voucher' ? ` · ${fmt(t.balance, { amount: c.balance })}` : ` · ${c.uses}/${c.max_uses ?? '∞'}`}</span>
            {canEdit ? <button type="button" className={smallButtonClass} disabled={busy} onClick={() => post({ action: 'code_toggle', code: c.code, active: !c.active })}>{c.active ? t.deactivate : t.activate}</button> : null}
          </p>
        ))}
      </EditorCard>
      <EditorCard title={t.loyalty} hint={t.loyaltyHint}>
        {canEdit ? <FinForm key={data.hourValue} busy={busy} submit={t.save} initial={{ hour_value: data.hourValue }} fields={[{ key: 'hour_value', label: t.hourValue, type: 'number' }]} onSubmit={(v) => post({ action: 'loyalty', hour_value: Number(v.hour_value) || 0 })} /> : null}
      </EditorCard>
      <EditorCard title={t.designs}>
        {data.designs.map((d) => (
          <p key={d.id} className={`${box} ${line}`}>
            <span>{d.title} {d.active ? '' : `(${t.hidden})`}</span>
            {canEdit ? <button type="button" className={smallButtonClass} onClick={() => setDesign(d)}>{t.edit}</button> : null}
          </p>
        ))}
        {design ? (
          <div className="space-y-2">
            <label className="block text-sm font-bold text-black dark:text-white">{t.nameCs}<input value={design.title} maxLength={120} onChange={(e) => setDesign({ ...design, title: e.target.value })} className="w-full rounded-xl border-2 border-black bg-white px-3 py-2 dark:border-white dark:bg-black" /></label>
            <ImageField module="shop" label={t.image} value={design.image || null} onChange={(url) => setDesign({ ...design, image: url ?? '' })} />
            <label className="flex items-center gap-2 text-sm font-bold text-black dark:text-white"><input type="checkbox" checked={design.active} onChange={(e) => setDesign({ ...design, active: e.target.checked })} />{t.active}</label>
            <button type="button" className={smallButtonClass} disabled={busy || !design.title.trim()} onClick={() => post({ action: 'design', id: design.id, row: { title: design.title, image: design.image, active: design.active } }, () => setDesign(null))}>{t.save}</button>
          </div>
        ) : canEdit ? (
          <button type="button" className={smallButtonClass} onClick={() => setDesign({ title: '', image: '', active: true })}>{t.addDesign}</button>
        ) : null}
      </EditorCard>
    </>
  );
}

function Settings({ data, canEdit, busy, post }: Props) {
  const t = useDictionary().admin.shop;
  const c = data.config;
  const list = (v: unknown, sep: RegExp) => String(v).split(sep).map((s) => s.trim()).filter(Boolean);
  return (
    <EditorCard title={t.sections.settings}>
      {canEdit ? (
        <FinForm
          busy={busy}
          submit={t.save}
          initial={{ ...c, pickup_slots: c.pickup_slots.join('\n'), admin_emails: c.admin_emails.join(', ') }}
          fields={[
            { key: 'open', label: t.openShop, type: 'check' },
            { key: 'closed_cs', label: t.closedCs },
            { key: 'closed_en', label: t.closedEn },
            { key: 'iban', label: t.iban },
            { key: 'expire_days', label: t.expireDays, type: 'number' },
            { key: 'pickup_location', label: t.pickupLocation },
            { key: 'pickup_slots', label: t.pickupSlots, type: 'textarea' },
            { key: 'admin_emails', label: t.adminEmails },
            { key: 'cash_account_id', label: t.cashAccount, type: 'select', options: [{ value: '', label: '—' }, ...data.accounts.map((a) => ({ value: a.id, label: a.name }))] },
            { key: 'terms_cs', label: t.termsCs, type: 'textarea' },
            { key: 'terms_en', label: t.termsEn, type: 'textarea' },
          ]}
          onSubmit={(v) => post({ action: 'config', config: { ...v, expire_days: Number(v.expire_days), pickup_slots: list(v.pickup_slots, /\n/), admin_emails: list(v.admin_emails, /,/) } })}
        />
      ) : null}
    </EditorCard>
  );
}
