'use client';

import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Loader2, Pencil, Plus, Save, Trash2, Upload, X } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import ConfirmModal from '@/app/components/ConfirmModal';
import { authJson } from '@/lib/http/auth-fetch';
import { buildCsv, downloadCsv } from '@/lib/csv';
import {
  MERCH_CATEGORIES,
  MERCH_ORDER_STATUSES,
  variantLabel,
  type MerchItemRow,
  type MerchOrderItemRow,
  type MerchOrderRow,
  type MerchOrderStatus,
  type MerchVariantRow,
  type MerchCouponRow,
} from '@/lib/merch';
import MerchPosPanel from './MerchPosPanel';
import MerchCouponsPanel from './MerchCouponsPanel';
import MerchVouchersPanel from './MerchVouchersPanel';
import type { GiftVoucherRow } from '@/lib/promo/vouchers';
import AdminModuleHeader from './ui/AdminModuleHeader';
import AdminPanel from './ui/AdminPanel';

type Data = { items: MerchItemRow[]; variants: MerchVariantRow[]; orders: MerchOrderRow[]; coupons: MerchCouponRow[]; vouchers?: GiftVoucherRow[]; orderItems: MerchOrderItemRow[] };
type ItemDraft = Omit<MerchItemRow, 'id'> & { id?: string };
type VariantDraft = { id?: string; item_id: string; size: string; color: string; stock_qty: number; active: boolean; sort_order: number };

const STATUS_STYLE: Record<MerchOrderStatus, string> = {
  pending_payment: 'bg-amber-100 text-amber-800',
  paid: 'bg-blue-100 text-blue-800',
  ready_for_pickup: 'bg-violet-100 text-violet-800',
  picked_up: 'bg-green-100 text-green-800',
  cancelled: 'bg-stone-200 text-stone-600',
};

const input = 'w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm dark:bg-black dark:border-white/30';
const btn = 'inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[10px] font-black uppercase tracking-widest transition disabled:opacity-50';

export default function MerchTab({
  lang,
  readOnly,
  uploadImage,
}: {
  lang: string;
  readOnly?: boolean;
  uploadImage?: (file: File, bucket: string, pathPrefix?: string) => Promise<string>;
}) {
  const dict = useDictionary();
  const t = dict.adminMerch as Record<string, string>;
  const catLabel = dict.merchPage as Record<string, string>;
  const { showToast } = useToast();
  const qc = useQueryClient();
  const locale = lang === 'en' ? 'en-GB' : 'cs-CZ';
  const money = (n: number) => `${Number(n || 0).toLocaleString(locale, { maximumFractionDigits: 2 })} Kč`;

  const [view, setView] = useState<'orders' | 'products' | 'coupons' | 'vouchers' | 'pos'>('orders');
  const [busy, setBusy] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'' | MerchOrderStatus>('');
  const [q, setQ] = useState('');
  const [notify, setNotify] = useState(true);
  const [itemDraft, setItemDraft] = useState<ItemDraft | null>(null);
  const [variantDraft, setVariantDraft] = useState<VariantDraft | null>(null);
  const [confirm, setConfirm] = useState<{ title: string; message: string; run: () => void } | null>(null);

  const data = useQuery({ queryKey: ['admin_merch'], queryFn: () => authJson<Data>('/api/admin/merch') });
  const d = data.data;

  const err = (e: unknown) => {
    const code = e instanceof Error ? e.message : String(e);
    return t[`err_${code}`] || code;
  };
  const call = async (payload: Record<string, unknown>, okMsg?: string) => {
    setBusy(true);
    try {
      const res = await authJson<Record<string, unknown>>('/api/admin/merch', { method: 'POST', json: payload });
      if (okMsg) showToast(okMsg, 'success');
      await qc.invalidateQueries({ queryKey: ['admin_merch'] });
      return res;
    } catch (e) {
      showToast(err(e), 'error');
      throw e;
    } finally {
      setBusy(false);
    }
  };

  const itemsByOrder = useMemo(() => {
    const m = new Map<string, MerchOrderItemRow[]>();
    for (const i of d?.orderItems || []) m.set(i.order_id, [...(m.get(i.order_id) || []), i]);
    return m;
  }, [d?.orderItems]);

  const orders = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (d?.orders || []).filter(
      (o) =>
        (!statusFilter || o.status === statusFilter) &&
        (!needle || [o.customer_name, o.customer_email, o.variable_symbol, o.pickup_code].some((s) => String(s || '').toLowerCase().includes(needle))),
    );
  }, [d?.orders, statusFilter, q]);

  const stats = useMemo(() => {
    const all = d?.orders || [];
    return {
      pending: all.filter((o) => o.status === 'pending_payment').length,
      toHandOver: all.filter((o) => o.status === 'paid' || o.status === 'ready_for_pickup').length,
      revenue: all.filter((o) => ['paid', 'ready_for_pickup', 'picked_up'].includes(o.status)).reduce((s, o) => s + Number(o.paid_amount ?? o.total_czk ?? 0), 0),
    };
  }, [d?.orders]);

  const setStatus = (o: MerchOrderRow, status: MerchOrderStatus) => {
    const run = () => call({ action: 'order_status', id: o.id, status, notify }, t.statusChanged).catch(() => {});
    if (status === 'cancelled') setConfirm({ title: t.cancelOrder, message: t.cancelConfirm, run });
    else run();
  };

  const exportOrders = () => {
    const rows = [
      [t.created, t.vs, t.pickupCode, t.customer, 'E-mail', t.items, t.total, t.status, t.note],
      ...orders.map((o) => [
        new Date(o.created_at).toLocaleString(locale),
        o.variable_symbol,
        o.pickup_code,
        o.customer_name,
        o.customer_email,
        (itemsByOrder.get(o.id) || []).map((i) => `${i.qty}× ${i.item_name}${i.variant_label ? ` (${i.variant_label})` : ''}`).join(', '),
        Number(o.total_czk),
        t[`status_${o.status}`] || o.status,
        o.note || '',
      ]),
    ];
    downloadCsv(`merch-objednavky-${new Date().toISOString().slice(0, 10)}.csv`, buildCsv(rows));
  };

  const saveItem = async () => {
    if (!itemDraft) return;
    const { id, ...item } = itemDraft;
    await call({ action: 'item_save', id, item: { ...item, price_czk: Number(item.price_czk) } }, t.saved)
      .then(() => setItemDraft(null))
      .catch(() => {});
  };
  const saveVariant = async () => {
    if (!variantDraft) return;
    const { id, ...variant } = variantDraft;
    await call({ action: 'variant_save', id, variant }, t.saved)
      .then(() => setVariantDraft(null))
      .catch(() => {});
  };

  const onUpload = async (f: File | undefined) => {
    if (!f || !uploadImage || !itemDraft) return;
    setBusy(true);
    try {
      const url = await uploadImage(f, 'gallery', 'merch');
      setItemDraft((cur) => (cur ? { ...cur, image_url: url } : cur));
    } catch (e) {
      showToast(err(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const tabBtn = (id: 'orders' | 'products' | 'coupons' | 'vouchers' | 'pos', label: string) => (
    <button
      type="button"
      onClick={() => setView(id)}
      className={`${btn} ${view === id ? 'bg-black text-white dark:bg-white dark:text-black' : 'border-2 border-black text-black dark:border-white dark:text-white'}`}
    >
      {label}
    </button>
  );

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <ConfirmModal
        isOpen={!!confirm}
        title={confirm?.title || ''}
        message={confirm?.message || ''}
        onConfirm={() => {
          confirm?.run();
          setConfirm(null);
        }}
        onClose={() => setConfirm(null)}
      />

      <AdminModuleHeader
        title={t.title}
        description={t.description}
        actions={
          <>
            {tabBtn('orders', t.tabOrders)}
            {tabBtn('products', t.tabProducts)}
            {tabBtn('coupons', t.tabCoupons)}
            {tabBtn('vouchers', t.tabVouchers)}
            {tabBtn('pos', t.tabPos)}
          </>
        }
      />

      {data.isLoading ? (
        <div className="flex justify-center p-10">
          <Loader2 className="animate-spin" />
        </div>
      ) : data.error ? (
        <AdminPanel className="p-6 text-sm text-red-600">{err(data.error)}</AdminPanel>
      ) : view === 'orders' ? (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            {[
              [t.statsPending, String(stats.pending)],
              [t.statsToHandOver, String(stats.toHandOver)],
              [t.statsRevenue, money(stats.revenue)],
            ].map(([label, value]) => (
              <AdminPanel key={label} className="p-5">
                <div className="text-[10px] font-black uppercase tracking-widest text-stone-500">{label}</div>
                <div className="mt-1 text-2xl font-black">{value}</div>
              </AdminPanel>
            ))}
          </div>

          <AdminPanel className="p-5 space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <input className={`${input} max-w-xs`} placeholder={t.search} value={q} onChange={(e) => setQ(e.target.value)} />
              <select className={`${input} max-w-[200px]`} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as MerchOrderStatus | '')}>
                <option value="">{t.filterAll}</option>
                {MERCH_ORDER_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {t[`status_${s}`]}
                  </option>
                ))}
              </select>
              {!readOnly && (
                <label className="flex items-center gap-2 text-xs font-bold">
                  <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />
                  {t.notify}
                </label>
              )}
              <button type="button" onClick={exportOrders} className={`${btn} ml-auto border-2 border-black dark:border-white`}>
                <Download size={14} /> {t.exportCsv}
              </button>
            </div>

            {!orders.length ? (
              <p className="text-sm text-stone-500">{t.noOrders}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-[10px] font-black uppercase tracking-widest text-stone-500">
                      <th className="p-2">{t.created}</th>
                      <th className="p-2">{t.customer}</th>
                      <th className="p-2">{t.items}</th>
                      <th className="p-2 text-right">{t.total}</th>
                      <th className="p-2">{t.vs} / {t.pickupCode}</th>
                      <th className="p-2">{t.status}</th>
                      {!readOnly && <th className="p-2" />}
                    </tr>
                  </thead>
                  <tbody>
                    {orders.map((o) => (
                      <tr key={o.id} className="border-t border-stone-100 align-top dark:border-white/10">
                        <td className="p-2 whitespace-nowrap">{new Date(o.created_at).toLocaleString(locale, { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })}</td>
                        <td className="p-2">
                          <div className="font-bold">{o.customer_name}</div>
                          <div className="text-xs text-stone-500">{o.customer_email}</div>
                          {o.note && <div className="mt-1 text-xs italic text-stone-600">„{o.note}“</div>}
                        </td>
                        <td className="p-2 text-xs">
                          {(itemsByOrder.get(o.id) || []).map((i) => (
                            <div key={i.id}>
                              {i.qty}× {i.item_name}
                              {i.variant_label ? <span className="text-stone-500"> ({i.variant_label})</span> : null}
                            </div>
                          ))}
                        </td>
                        <td className="p-2 text-right font-bold whitespace-nowrap">{money(o.total_czk)}</td>
                        <td className="p-2 font-mono text-xs">
                          <div>{o.variable_symbol}</div>
                          <div className="font-black tracking-widest">{o.pickup_code}</div>
                        </td>
                        <td className="p-2">
                          <span className={`rounded-lg px-2 py-1 text-[10px] font-black uppercase tracking-widest ${STATUS_STYLE[o.status]}`}>{t[`status_${o.status}`]}</span>
                          {o.bank_transaction_id && <div className="mt-1 text-[10px] text-stone-500">{t.bankMatched}</div>}
                        </td>
                        {!readOnly && (
                          <td className="p-2">
                            <div className="flex flex-wrap justify-end gap-1">
                              {o.status === 'pending_payment' && (
                                <button disabled={busy} onClick={() => setStatus(o, 'paid')} className={`${btn} bg-blue-600 text-white`}>{t.markPaid}</button>
                              )}
                              {o.status === 'paid' && (
                                <button disabled={busy} onClick={() => setStatus(o, 'ready_for_pickup')} className={`${btn} bg-violet-600 text-white`}>{t.markReady}</button>
                              )}
                              {(o.status === 'paid' || o.status === 'ready_for_pickup') && (
                                <button disabled={busy} onClick={() => setStatus(o, 'picked_up')} className={`${btn} bg-green-600 text-white`}>{t.markPickedUp}</button>
                              )}
                              {o.status === 'paid' && !o.bank_transaction_id && (
                                <button disabled={busy} onClick={() => setStatus(o, 'pending_payment')} className={`${btn} border border-stone-300`}>{t.revertPending}</button>
                              )}
                              {o.status !== 'cancelled' && o.status !== 'picked_up' && (
                                <button disabled={busy} onClick={() => setStatus(o, 'cancelled')} className={`${btn} border border-red-300 text-red-700`}>{t.cancelOrder}</button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </AdminPanel>
        </>
      ) : view === 'pos' ? (
        <MerchPosPanel lang={lang} items={d?.items || []} variants={d?.variants || []} readOnly={readOnly} t={t} money={money} onDone={() => void qc.invalidateQueries({ queryKey: ['admin_merch'] })} />
      ) : view === 'vouchers' ? (
        <MerchVouchersPanel vouchers={d?.vouchers || []} readOnly={readOnly} busy={busy} t={t} money={money} call={call} askConfirm={(message, run) => setConfirm({ title: t.voucherCancel, message, run })} />
      ) : view === 'coupons' ? (
        <MerchCouponsPanel coupons={d?.coupons || []} readOnly={readOnly} busy={busy} t={t} money={money} call={call} askDelete={(message, run) => setConfirm({ title: t.delete, message, run })} />
      ) : (
        <>
          {!readOnly && !itemDraft && (
            <button
              type="button"
              onClick={() => setItemDraft({ name_cs: '', name_en: '', description_cs: '', description_en: '', price_czk: 0, image_url: '', category: 'clothing', active: true, sort_order: 0 })}
              className={`${btn} bg-green-600 text-white`}
            >
              <Plus size={14} /> {t.newProduct}
            </button>
          )}

          {itemDraft && (
            <AdminPanel className="p-5 space-y-3">
              <h3 className="text-lg font-black">{itemDraft.id ? t.editProduct : t.newProduct}</h3>
              <div className="grid gap-3 md:grid-cols-2">
                <label className="text-xs font-bold">{t.nameCs}<input className={input} value={itemDraft.name_cs} onChange={(e) => setItemDraft({ ...itemDraft, name_cs: e.target.value })} /></label>
                <label className="text-xs font-bold">{t.nameEn}<input className={input} value={itemDraft.name_en || ''} onChange={(e) => setItemDraft({ ...itemDraft, name_en: e.target.value })} /></label>
                <label className="text-xs font-bold">{t.descCs}<textarea rows={3} className={input} value={itemDraft.description_cs} onChange={(e) => setItemDraft({ ...itemDraft, description_cs: e.target.value })} /></label>
                <label className="text-xs font-bold">{t.descEn}<textarea rows={3} className={input} value={itemDraft.description_en} onChange={(e) => setItemDraft({ ...itemDraft, description_en: e.target.value })} /></label>
                <label className="text-xs font-bold">{t.price}<input type="number" min={0} step={1} className={input} value={itemDraft.price_czk} onChange={(e) => setItemDraft({ ...itemDraft, price_czk: Number(e.target.value) })} /></label>
                <label className="text-xs font-bold">{t.category}
                  <select className={input} value={itemDraft.category} onChange={(e) => setItemDraft({ ...itemDraft, category: e.target.value as ItemDraft['category'] })}>
                    {MERCH_CATEGORIES.map((c) => <option key={c} value={c}>{catLabel[`cat_${c}`] || c}</option>)}
                  </select>
                </label>
                <label className="text-xs font-bold">{t.image}
                  <div className="flex gap-2">
                    <input className={input} value={itemDraft.image_url || ''} onChange={(e) => setItemDraft({ ...itemDraft, image_url: e.target.value })} />
                    {uploadImage && (
                      <label className={`${btn} cursor-pointer border-2 border-black dark:border-white`} title={t.upload}>
                        <Upload size={14} />
                        <input type="file" accept="image/*" className="hidden" onChange={(e) => onUpload(e.target.files?.[0])} />
                      </label>
                    )}
                  </div>
                </label>
                <label className="text-xs font-bold">{t.sortOrder}<input type="number" className={input} value={itemDraft.sort_order} onChange={(e) => setItemDraft({ ...itemDraft, sort_order: Number(e.target.value) })} /></label>
              </div>
              <label className="flex items-center gap-2 text-sm font-bold">
                <input type="checkbox" checked={itemDraft.active} onChange={(e) => setItemDraft({ ...itemDraft, active: e.target.checked })} /> {t.active}
              </label>
              <div className="flex gap-2">
                <button disabled={busy} onClick={saveItem} className={`${btn} bg-green-600 text-white`}><Save size={14} /> {t.save}</button>
                <button onClick={() => setItemDraft(null)} className={`${btn} border border-stone-300`}><X size={14} /> {t.cancel}</button>
              </div>
            </AdminPanel>
          )}

          {!d?.items.length ? (
            <AdminPanel className="p-6 text-sm text-stone-500">{t.noProducts}</AdminPanel>
          ) : (
            d.items.map((item) => {
              const variants = d.variants.filter((v) => v.item_id === item.id);
              return (
                <AdminPanel key={item.id} className="p-5 space-y-3">
                  <div className="flex flex-wrap items-start gap-4">
                    {item.image_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={item.image_url} alt="" className="h-20 w-20 rounded-xl object-cover border border-stone-200" />
                    ) : null}
                    <div className="min-w-0 flex-1">
                      <div className="text-lg font-black">
                        {item.name_cs} {!item.active && <span className="ml-2 rounded bg-stone-200 px-2 py-0.5 text-[10px] uppercase text-stone-600">{t.inactive}</span>}
                      </div>
                      <div className="text-sm text-stone-500">{catLabel[`cat_${item.category}`] || item.category} · {money(item.price_czk)}</div>
                    </div>
                    {!readOnly && (
                      <div className="flex gap-2">
                        <button onClick={() => setItemDraft({ ...item, name_en: item.name_en || '', image_url: item.image_url || '', price_czk: Number(item.price_czk) })} className={`${btn} border border-stone-300`}><Pencil size={14} /></button>
                        <button
                          onClick={() => setConfirm({ title: t.delete, message: t.deleteConfirm, run: () => call({ action: 'item_delete', id: item.id }, t.deleted).catch(() => {}) })}
                          className={`${btn} border border-red-300 text-red-700`}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="text-[10px] font-black uppercase tracking-widest text-stone-500">{t.variants}</div>
                  {!variants.length && <p className="text-xs text-amber-700">{t.noVariants}</p>}
                  <div className="space-y-1">
                    {variants.map((v) =>
                      variantDraft?.id === v.id ? null : (
                        <div key={v.id} className="flex items-center gap-3 rounded-xl bg-stone-50 px-3 py-2 text-sm dark:bg-white/5">
                          <span className="flex-1 font-bold">{variantLabel(v) || '—'}{!v.active && <span className="ml-2 text-xs text-stone-500">({t.inactive})</span>}</span>
                          <span className={v.stock_qty > 0 ? 'text-green-700' : 'text-red-600'}>{t.stock}: {v.stock_qty}</span>
                          {!readOnly && (
                            <>
                              <button onClick={() => setVariantDraft({ id: v.id, item_id: v.item_id, size: v.size || '', color: v.color || '', stock_qty: v.stock_qty, active: v.active, sort_order: v.sort_order })} className="text-stone-500 hover:text-black"><Pencil size={14} /></button>
                              <button onClick={() => setConfirm({ title: t.delete, message: t.deleteConfirm, run: () => call({ action: 'variant_delete', id: v.id }, t.deleted).catch(() => {}) })} className="text-red-500 hover:text-red-700"><Trash2 size={14} /></button>
                            </>
                          )}
                        </div>
                      ),
                    )}
                  </div>

                  {variantDraft && variantDraft.item_id === item.id && (
                    <div className="flex flex-wrap items-end gap-2 rounded-xl border border-stone-200 p-3">
                      <label className="text-xs font-bold">{t.size}<input className={input} value={variantDraft.size} onChange={(e) => setVariantDraft({ ...variantDraft, size: e.target.value })} /></label>
                      <label className="text-xs font-bold">{t.color}<input className={input} value={variantDraft.color} onChange={(e) => setVariantDraft({ ...variantDraft, color: e.target.value })} /></label>
                      <label className="text-xs font-bold w-24">{t.stock}<input type="number" min={0} className={input} value={variantDraft.stock_qty} onChange={(e) => setVariantDraft({ ...variantDraft, stock_qty: Math.max(0, Number(e.target.value)) })} /></label>
                      <label className="flex items-center gap-1 text-xs font-bold pb-2"><input type="checkbox" checked={variantDraft.active} onChange={(e) => setVariantDraft({ ...variantDraft, active: e.target.checked })} /> {t.active}</label>
                      <button disabled={busy} onClick={saveVariant} className={`${btn} bg-green-600 text-white`}><Save size={14} /> {t.save}</button>
                      <button onClick={() => setVariantDraft(null)} className={`${btn} border border-stone-300`}><X size={14} /></button>
                    </div>
                  )}
                  {!readOnly && !variantDraft && (
                    <button onClick={() => setVariantDraft({ item_id: item.id, size: '', color: '', stock_qty: 0, active: true, sort_order: variants.length })} className={`${btn} border-2 border-black dark:border-white`}>
                      <Plus size={14} /> {t.addVariant}
                    </button>
                  )}
                </AdminPanel>
              );
            })
          )}
        </>
      )}
    </div>
  );
}
