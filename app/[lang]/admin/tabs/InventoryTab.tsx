'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import FormField from '@/app/components/ui/FormField';
import Notice from '@/app/components/ui/Notice';
import { smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';
import { INV_CATEGORIES, INV_OWNERS, INV_STATUSES, LOG_KINDS, isOverdue, type InvConfig, type InvItem, type Loan, type LogKind } from '@/lib/inventory';
import { getSupabase } from '@/lib/supabase';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { CheckboxField, DateTimeField, EditorCard, SelectField, StatusPill, TextArea } from './editor';
import { LoadError, Loading, formatDateTime } from './shared';

type LogRow = { id: string; item_id: string | null; kind: LogKind; text: string; cost_czk: number; photo_path: string | null; resolved_at: string | null; created_at: string };
type Wish = { id: string; name: string; note: string; price_czk: number; done: boolean };
export type InventoryData = { items: InvItem[]; log: LogRow[]; wishlist: Wish[]; events: { id: string; title: string; starts_at: string }[]; loans: Loan[]; config: InvConfig };
export const INVENTORY_KEY = ['admin', 'inventory'];

type ItemForm = Omit<InvItem, 'id' | 'qr_token' | 'holder_id' | 'last_audit_at' | 'accessories'> & { accessories: string };
const NEW_ITEM: ItemForm = {
  name: '', category: 'equipment', description: '', room: 'A51', location: '', owner: 'pupen', external_lender: '', external_return_by: null, quantity: 1, min_quantity: 0, bundle: '', accessories: '',
  serial_number: '', warranty_until: null, next_inspection: null, invoice_url: '', manual_url: '', requires_training: false, is_public: false, price_member_czk: 0, price_external_czk: 0, deposit_czk: 0, status: 'available',
};
const SECTIONS = ['overview', 'loans', 'items', 'wishlist', 'settings'] as const;
const row = 'flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-black p-3 text-sm font-medium text-black dark:border-white dark:text-white';

export function useInventoryAction() {
  const t = useDictionary().admin.inventory;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ url = '/api/admin/inventory', method = 'POST', body }: { url?: string; method?: string; body: unknown }) => authFetch(url, { method, body: JSON.stringify(body) }),
    onSuccess: () => {
      showToast(t.saved, 'success');
      void client.invalidateQueries({ queryKey: INVENTORY_KEY });
    },
    onError: (error) => showToast(errorMessage(error), 'error'),
  });
}

/** Sklad & půjčovna: přehled, výpůjčky, majetek, nákupní seznam a nastavení. */
export default function InventoryTab({ canEdit }: { canEdit: boolean }) {
  const t = useDictionary().admin.inventory;
  const lang = useLang();
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const [section, setSection] = useState<(typeof SECTIONS)[number]>('overview');
  const query = useQuery({ queryKey: INVENTORY_KEY, queryFn: () => authFetch<InventoryData>('/api/admin/inventory') });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  const data = query.data;

  const exportCsv = async () => {
    const { data: auth } = await getSupabase().auth.getSession();
    const res = await fetch('/api/admin/inventory/export', { headers: { Authorization: `Bearer ${auth.session?.access_token ?? ''}` } });
    if (!res.ok) return showToast(t.exportError, 'error');
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = 'inventura.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        {SECTIONS.map((s) => (
          <button key={s} type="button" aria-pressed={section === s} className={`${smallButtonClass} ${section === s ? 'ring-2 ring-green-500' : ''}`} onClick={() => setSection(s)}>
            {t.sections[s]}
          </button>
        ))}
        <Link href={`/${lang}/admin/inventar/skener`} className={smallButtonClass}>{t.scannerTitle}</Link>
        <Link href={`/${lang}/admin/inventar/stitky`} className={smallButtonClass}>{t.labels}</Link>
        <button type="button" className={smallButtonClass} onClick={() => void exportCsv()}>{t.export}</button>
      </div>
      {section === 'overview' ? <Overview data={data} canEdit={canEdit} /> : null}
      {section === 'loans' ? <Loans data={data} canEdit={canEdit} /> : null}
      {section === 'items' ? <Items data={data} canEdit={canEdit} /> : null}
      {section === 'wishlist' ? <Wishlist data={data} canEdit={canEdit} /> : null}
      {section === 'settings' ? <Settings config={data.config} canEdit={canEdit} /> : null}
    </div>
  );
}

function Overview({ data, canEdit }: { data: InventoryData; canEdit: boolean }) {
  const t = useDictionary().admin.inventory;
  const lang = useLang();
  const act = useInventoryAction();
  const [now] = useState(() => Date.now());
  const soon = (date: string | null) => !!date && Date.parse(date) - now < 30 * 86_400_000;
  const out = data.loans.filter((l) => l.status === 'issued');
  const low = data.items.filter((i) => i.category === 'consumable' && i.status !== 'retired' && i.quantity < i.min_quantity);
  const dates = data.items.filter((i) => i.status !== 'retired' && (soon(i.next_inspection) || soon(i.warranty_until) || soon(i.external_return_by)));
  const open = data.log.filter((l) => !l.resolved_at && l.kind !== 'stock' && l.kind !== 'key_handover');
  const stats = new Map<string, number>();
  for (const loan of data.loans.filter((l) => l.status === 'issued' || l.status === 'returned')) for (const i of loan.items) stats.set(i.name, (stats.get(i.name) ?? 0) + i.qty);
  const itemName = (id: string | null) => data.items.find((i) => i.id === id)?.name ?? t.clubroom;
  const photo = async (path: string) => {
    const res = await authFetch<{ url: string }>(`/api/admin/inventory/photo?path=${encodeURIComponent(path)}`);
    window.open(res.url, '_blank', 'noopener');
  };
  return (
    <>
      <EditorCard title={t.outTitle}>
        {out.length ? out.map((l) => (
          <p key={l.id} className={row}>
            <span>{l.borrower_name}: {l.items.map((i) => `${i.qty}× ${i.name}`).join(', ')} · {formatDateTime(l.ends_at, lang)}</span>
            {isOverdue(l) ? <StatusPill tone="red">{t.overdue}</StatusPill> : null}
          </p>
        )) : <p className="text-sm font-medium">{t.nothing}</p>}
      </EditorCard>
      {low.length || dates.length ? (
        <Notice tone="info">
          {low.map((i) => <span key={i.id} className="block">{fmt(t.lowStock, { name: i.name, n: i.quantity, min: i.min_quantity })}</span>)}
          {dates.map((i) => <span key={i.id} className="block">{fmt(t.dueSoon, { name: i.name, dates: [i.next_inspection, i.warranty_until, i.external_return_by].filter(Boolean).join(', ') })}</span>)}
        </Notice>
      ) : null}
      <EditorCard title={t.reportsTitle}>
        {open.length ? open.map((l) => (
          <div key={l.id} className={row}>
            <span>{t.logKinds[l.kind]} · {itemName(l.item_id)} · {l.text} · {formatDateTime(l.created_at, lang)}</span>
            <span className="flex gap-2">
              {l.photo_path ? <button type="button" className={smallButtonClass} onClick={() => void photo(l.photo_path!)}>{t.photo}</button> : null}
              {canEdit ? <button type="button" className={smallButtonClass} disabled={act.isPending} onClick={() => act.mutate({ body: { action: 'resolve', id: l.id } })}>{t.resolve}</button> : null}
            </span>
          </div>
        )) : <p className="text-sm font-medium">{t.nothing}</p>}
      </EditorCard>
      {stats.size ? (
        <EditorCard title={t.statsTitle}>
          <ol className="list-decimal pl-5 text-sm font-medium text-black dark:text-white">
            {[...stats].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name, n]) => <li key={name}>{name} — {n}×</li>)}
          </ol>
        </EditorCard>
      ) : null}
    </>
  );
}

function Loans({ data, canEdit }: { data: InventoryData; canEdit: boolean }) {
  const t = useDictionary().admin.inventory;
  const lang = useLang();
  const act = useInventoryAction();
  const { showToast } = useToast();
  const client = useQueryClient();
  const [adding, setAdding] = useState(false);
  // INV-013: odškrtnuté = chybí; zapíše se ke stavu položky při vydání nebo vrácení.
  const [missing, setMissing] = useState<Record<string, boolean>>({});
  const patch = (loan: Loan, body: Record<string, unknown>) => {
    const notes = loan.items.flatMap((i) => {
      const gone = i.accessories.filter((a) => missing[`${loan.id}:${i.item_id}:${a}`]);
      return gone.length ? [{ item_id: i.item_id, note: fmt(t.missing, { list: gone.join(', ') }).slice(0, 500) }] : [];
    });
    act.mutate({ url: `/api/admin/inventory/loans/${loan.id}`, method: 'PATCH', body: notes.length && (body.action === 'issue' || body.action === 'return') ? { ...body, notes } : body });
  };
  const upload = async (loan: string, item: string, phase: 'out' | 'in', file?: File) => {
    if (!file) return;
    const body = new FormData();
    body.set('loan_id', loan);
    body.set('item_id', item);
    body.set('phase', phase);
    body.set('photo', file);
    const { data: auth } = await getSupabase().auth.getSession();
    const res = await fetch('/api/admin/inventory/photo', { method: 'POST', headers: { Authorization: `Bearer ${auth.session?.access_token ?? ''}` }, body });
    showToast(res.ok ? t.saved : t.photoError, res.ok ? 'success' : 'error');
    void client.invalidateQueries({ queryKey: INVENTORY_KEY });
  };
  const open = async (path: string) => window.open((await authFetch<{ url: string }>(`/api/admin/inventory/photo?path=${encodeURIComponent(path)}`)).url, '_blank', 'noopener');
  const order = ['requested', 'issued', 'approved', 'returned', 'rejected', 'cancelled'];
  const loans = [...data.loans].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));

  return (
    <EditorCard title={t.sections.loans} hint={t.loansHint}>
      {canEdit ? (
        adding ? <LoanForm data={data} onDone={() => setAdding(false)} /> : (
          <button type="button" className={smallButtonClass} onClick={() => setAdding(true)}><Plus size={14} aria-hidden="true" />{t.newLoan}</button>
        )
      ) : null}
      {loans.length ? null : <p className="text-sm font-medium">{t.nothing}</p>}
      {loans.map((loan) => (
        <div key={loan.id} className="space-y-2 rounded-xl border-2 border-black p-3 text-sm text-black dark:border-white dark:text-white">
          <p className="font-extrabold">
            {loan.borrower_name} · {formatDateTime(loan.starts_at, lang)} – {formatDateTime(loan.ends_at, lang)} <StatusPill tone={isOverdue(loan) ? 'red' : loan.status === 'requested' ? 'amber' : 'neutral'}>{isOverdue(loan) ? t.overdue : t.loanStatuses[loan.status]}</StatusPill>
          </p>
          <p className="font-medium">{fmt(t.money, { fee: loan.fee_czk, deposit: loan.deposit_czk, state: t.depositStates[loan.deposit_state], vs: loan.vs })}{loan.confirmed_at ? ` · ${t.confirmed}` : ''}</p>
          {loan.note ? <p className="font-medium">{loan.note}</p> : null}
          {loan.items.map((i) => (
            <div key={i.item_id} className="flex flex-wrap items-center gap-2 font-medium">
              {i.qty}× {i.name}{i.requires_training ? ` (${t.training})` : ''}
              {i.condition_note ? <span className="text-xs">({i.condition_note})</span> : null}
              {canEdit && (loan.status === 'approved' || loan.status === 'issued')
                ? i.accessories.map((a) => {
                    const key = `${loan.id}:${i.item_id}:${a}`;
                    return (
                      <label key={a} className="flex items-center gap-1 text-xs font-bold">
                        <input type="checkbox" checked={!missing[key]} onChange={(e) => setMissing((m) => ({ ...m, [key]: !e.target.checked }))} className="h-4 w-4" />
                        {a}
                      </label>
                    );
                  })
                : null}
              {i.photo_out ? <button type="button" className={smallButtonClass} onClick={() => void open(i.photo_out!)}>{t.photoOut}</button> : null}
              {i.photo_in ? <button type="button" className={smallButtonClass} onClick={() => void open(i.photo_in!)}>{t.photoIn}</button> : null}
              {canEdit && (loan.status === 'approved' || loan.status === 'issued') ? (
                <label className="text-xs font-bold">
                  {loan.status === 'approved' ? t.addPhotoOut : t.addPhotoIn}
                  <input type="file" accept="image/*" capture="environment" className="block text-xs" onChange={(e) => void upload(loan.id, i.item_id, loan.status === 'approved' ? 'out' : 'in', e.target.files?.[0])} />
                </label>
              ) : null}
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <Link href={`/${lang}/pujcovna/protokol/${loan.id}`} className={smallButtonClass}>{t.protocol}</Link>
            {canEdit && loan.status === 'requested' ? (
              <>
                <button type="button" className={smallButtonClass} disabled={act.isPending} onClick={() => {
                  const training = loan.items.some((i) => i.requires_training);
                  if (training && !window.confirm(t.trainingConfirm)) return;
                  patch(loan, { action: 'approve', training_confirmed: training });
                }}>{t.actions.approve}</button>
                <button type="button" className={smallButtonClass} disabled={act.isPending} onClick={() => patch(loan, { action: 'reject' })}>{t.actions.reject}</button>
              </>
            ) : null}
            {canEdit && loan.status === 'approved' ? (
              <>
                <button type="button" className={smallButtonClass} disabled={act.isPending} onClick={() => patch(loan, { action: 'issue', deposit_state: loan.deposit_czk ? 'received' : 'none' })}>{t.actions.issue}</button>
                <button type="button" className={smallButtonClass} disabled={act.isPending} onClick={() => patch(loan, { action: 'cancel' })}>{t.actions.cancel}</button>
              </>
            ) : null}
            {canEdit && loan.status === 'issued' ? (
              <button type="button" className={smallButtonClass} disabled={act.isPending} onClick={() => patch(loan, { action: 'return', deposit_state: loan.deposit_state === 'received' ? 'returned' : loan.deposit_state })}>{t.actions.return}</button>
            ) : null}
            {canEdit && loan.deposit_state === 'received' ? (
              <button type="button" className={smallButtonClass} disabled={act.isPending} onClick={() => patch(loan, { action: 'deposit', deposit_state: 'forfeited' })}>{t.actions.forfeit}</button>
            ) : null}
          </div>
        </div>
      ))}
    </EditorCard>
  );
}

/** Výpůjčka zadaná správcem (i pro někoho bez účtu), volitelně navázaná na akci (INV-025). */
export function LoanForm({ data, eventId, startsAt, onDone }: { data: InventoryData; eventId?: string; startsAt?: string | null; onDone: () => void }) {
  const t = useDictionary().admin.inventory;
  const act = useInventoryAction();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [event, setEvent] = useState(eventId ?? '');
  const [from, setFrom] = useState<string | null>(startsAt ?? null);
  const [to, setTo] = useState<string | null>(startsAt ? new Date(Date.parse(startsAt) + 86_400_000).toISOString() : null);
  const [qty, setQty] = useState<Record<string, number>>({});
  const items = Object.entries(qty).filter(([, n]) => n > 0).map(([id, n]) => ({ id, qty: n }));
  return (
    <div className="space-y-3 rounded-xl border-2 border-black p-3 dark:border-white">
      <FormField label={t.borrower} value={name} maxLength={160} onChange={(e) => setName(e.target.value)} />
      <FormField label={t.borrowerEmail} type="email" value={email} maxLength={200} onChange={(e) => setEmail(e.target.value)} />
      {eventId ? null : <SelectField label={t.event} value={event} options={[{ value: '', label: '—' }, ...data.events.map((e) => ({ value: e.id, label: e.title }))]} onChange={setEvent} />}
      <DateTimeField label={t.from} value={from} onChange={setFrom} />
      <DateTimeField label={t.to} value={to} onChange={setTo} />
      <div className="max-h-64 space-y-1 overflow-y-auto">
        {data.items.filter((i) => i.status === 'available' && i.category !== 'consumable' && i.category !== 'key').map((i) => (
          <label key={i.id} className="flex items-center justify-between gap-2 text-sm font-bold text-black dark:text-white">
            {i.name}
            <input type="number" min={0} max={i.quantity} value={qty[i.id] ?? 0} onChange={(e) => setQty((q) => ({ ...q, [i.id]: Number(e.target.value) }))} className="w-20 rounded-xl border-2 border-black bg-white px-2 py-1 dark:border-white dark:bg-black" />
          </label>
        ))}
      </div>
      <div className="flex gap-2">
        <button type="button" className={smallButtonClass} disabled={act.isPending || !name.trim() || !from || !to || !items.length} onClick={() => act.mutate({ body: { action: 'loan', borrower_name: name, borrower_email: email, event_id: event || null, from, to, items, note: '' } }, { onSuccess: onDone })}>{t.save}</button>
        <button type="button" className={smallButtonClass} onClick={onDone}>{t.cancel}</button>
      </div>
    </div>
  );
}

function Items({ data, canEdit }: { data: InventoryData; canEdit: boolean }) {
  const t = useDictionary().admin.inventory;
  const lang = useLang();
  const act = useInventoryAction();
  const [edit, setEdit] = useState<{ id?: string; form: ItemForm } | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [logText, setLogText] = useState('');
  const [logCost, setLogCost] = useState(0);
  const [logKind, setLogKind] = useState<LogKind>('fault');
  const set = <K extends keyof ItemForm>(k: K, v: ItemForm[K]) => setEdit((e) => (e ? { ...e, form: { ...e.form, [k]: v } } : e));
  const items = data.items.filter((i) => `${i.name} ${i.location} ${i.serial_number} ${i.bundle}`.toLowerCase().includes(filter.toLowerCase()));

  const save = () => {
    if (!edit) return;
    const item = { ...edit.form, accessories: edit.form.accessories.split(',').map((a) => a.trim()).filter(Boolean) };
    act.mutate({ body: { action: 'save_item', id: edit.id, item } }, { onSuccess: () => setEdit(null) });
  };

  if (edit) {
    const f = edit.form;
    const text = (k: 'name' | 'room' | 'location' | 'bundle' | 'serial_number' | 'invoice_url' | 'manual_url' | 'external_lender' | 'accessories', max: number) => (
      <FormField label={t.fields[k]} value={f[k]} maxLength={max} onChange={(e) => set(k, e.target.value)} />
    );
    const num = (k: 'quantity' | 'min_quantity' | 'price_member_czk' | 'price_external_czk' | 'deposit_czk') => (
      <FormField label={t.fields[k]} type="number" min={0} value={f[k]} onChange={(e) => set(k, Math.max(0, Math.floor(Number(e.target.value))))} />
    );
    const day = (k: 'warranty_until' | 'next_inspection' | 'external_return_by') => <FormField label={t.fields[k]} type="date" value={f[k] ?? ''} onChange={(e) => set(k, e.target.value || null)} />;
    return (
      <EditorCard title={edit.id ? f.name : t.newItem}>
        {text('name', 160)}
        <SelectField label={t.fields.category} value={f.category} options={INV_CATEGORIES.map((c) => ({ value: c, label: t.categories[c] }))} onChange={(v) => set('category', v)} />
        <SelectField label={t.fields.status} value={f.status} options={INV_STATUSES.map((s) => ({ value: s, label: t.statuses[s] }))} onChange={(v) => set('status', v)} />
        <SelectField label={t.fields.owner} value={f.owner} options={INV_OWNERS.map((o) => ({ value: o, label: t.owners[o] }))} onChange={(v) => set('owner', v)} />
        <TextArea label={t.fields.description} value={f.description} maxLength={2000} onChange={(v) => set('description', v)} />
        {text('room', 40)}
        {text('location', 120)}
        {num('quantity')}
        {f.category === 'consumable' ? num('min_quantity') : null}
        {text('bundle', 80)}
        {text('accessories', 600)}
        {text('serial_number', 120)}
        {day('warranty_until')}
        {day('next_inspection')}
        {text('invoice_url', 500)}
        {text('manual_url', 500)}
        {f.owner === 'external' || f.category === 'borrowed' ? <>{text('external_lender', 160)}{day('external_return_by')}</> : null}
        {num('price_member_czk')}
        {num('price_external_czk')}
        {num('deposit_czk')}
        <CheckboxField label={t.fields.is_public} checked={f.is_public} onChange={(v) => set('is_public', v)} />
        <CheckboxField label={t.fields.requires_training} checked={f.requires_training} onChange={(v) => set('requires_training', v)} />
        <div className="flex gap-2">
          <button type="button" className={smallButtonClass} disabled={act.isPending || !f.name.trim()} onClick={save}>{t.save}</button>
          <button type="button" className={smallButtonClass} onClick={() => setEdit(null)}>{t.cancel}</button>
        </div>
      </EditorCard>
    );
  }

  return (
    <EditorCard title={t.sections.items}>
      <FormField label={t.search} value={filter} onChange={(e) => setFilter(e.target.value)} />
      {canEdit ? <button type="button" className={smallButtonClass} onClick={() => setEdit({ form: NEW_ITEM })}><Plus size={14} aria-hidden="true" />{t.newItem}</button> : null}
      {items.map((item) => {
        const history = data.loans.filter((l) => l.items.some((i) => i.item_id === item.id));
        const log = data.log.filter((l) => l.item_id === item.id);
        const cost = log.reduce((sum, l) => sum + l.cost_czk, 0);
        return (
          <div key={item.id} className="space-y-2 rounded-xl border-2 border-black p-3 text-sm text-black dark:border-white dark:text-white">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button type="button" className="text-left font-extrabold underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-green-500" aria-expanded={detail === item.id} onClick={() => setDetail(detail === item.id ? null : item.id)}>
                {item.quantity}× {item.name}
              </button>
              <span className="flex flex-wrap items-center gap-2">
                <StatusPill tone={item.status === 'available' ? 'green' : 'amber'}>{t.statuses[item.status]}</StatusPill>
                {canEdit && item.category === 'consumable' ? (
                  <>
                    <button type="button" className={smallButtonClass} disabled={act.isPending || item.quantity < 1} onClick={() => act.mutate({ body: { action: 'stock', id: item.id, delta: -1 } })}>−1</button>
                    <button type="button" className={smallButtonClass} disabled={act.isPending} onClick={() => act.mutate({ body: { action: 'stock', id: item.id, delta: 1 } })}>+1</button>
                    <button type="button" className={smallButtonClass} disabled={act.isPending} onClick={() => act.mutate({ body: { action: 'stock', id: item.id, delta: 10 } })}>+10</button>
                  </>
                ) : null}
                {canEdit ? (
                  <button type="button" className={smallButtonClass} aria-label={`${t.edit}: ${item.name}`} onClick={() => {
                    // Jen pole formuláře (bez id, tokenu a stavu inventury), API je přísné.
                    const form = Object.fromEntries(Object.keys(NEW_ITEM).map((k) => [k, item[k as keyof ItemForm]])) as unknown as ItemForm;
                    setEdit({ id: item.id, form: { ...form, accessories: item.accessories.join(', ') } });
                  }}><Pencil size={14} aria-hidden="true" /></button>
                ) : null}
              </span>
            </div>
            <p className="font-medium">{t.categories[item.category]} · {item.room} {item.location} · {t.owners[item.owner]}</p>
            {detail === item.id ? (
              <div className="space-y-2 border-t-2 border-black pt-2 font-medium dark:border-white">
                <p>{t.history}:</p>
                {history.length ? history.map((l) => <p key={l.id} className="text-xs">{l.borrower_name} · {formatDateTime(l.starts_at, lang)} – {formatDateTime(l.ends_at, lang)} · {t.loanStatuses[l.status]}</p>) : <p className="text-xs">{t.nothing}</p>}
                <p>{fmt(t.repairCost, { amount: cost })}</p>
                {log.map((l) => <p key={l.id} className="text-xs">{formatDateTime(l.created_at, lang)} · {t.logKinds[l.kind]} · {l.text}{l.cost_czk ? ` · ${l.cost_czk} Kč` : ''}</p>)}
                {canEdit ? (
                  <div className="space-y-2">
                    <SelectField label={t.logKind} value={logKind} options={LOG_KINDS.filter((k) => k !== 'stock').map((k) => ({ value: k, label: t.logKinds[k] }))} onChange={setLogKind} />
                    <FormField label={t.logText} value={logText} maxLength={1000} onChange={(e) => setLogText(e.target.value)} />
                    <FormField label={t.logCost} type="number" min={0} value={logCost} onChange={(e) => setLogCost(Math.max(0, Math.floor(Number(e.target.value))))} />
                    <button type="button" className={smallButtonClass} disabled={act.isPending || !logText.trim()} onClick={() => act.mutate({ body: { action: 'log', item_id: item.id, kind: logKind, text: logText, cost_czk: logCost } }, { onSuccess: () => { setLogText(''); setLogCost(0); } })}>{t.addLog}</button>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      })}
    </EditorCard>
  );
}

function Wishlist({ data, canEdit }: { data: InventoryData; canEdit: boolean }) {
  const t = useDictionary().admin.inventory;
  const act = useInventoryAction();
  const [name, setName] = useState('');
  const [price, setPrice] = useState(0);
  return (
    <EditorCard title={t.sections.wishlist}>
      {data.wishlist.map((w) => (
        <div key={w.id} className={row}>
          <span className={w.done ? 'line-through' : ''}>{w.name} {w.price_czk ? `· ${w.price_czk} Kč` : ''}</span>
          {canEdit ? (
            <span className="flex gap-2">
              <button type="button" className={smallButtonClass} disabled={act.isPending} onClick={() => act.mutate({ body: { action: 'wish', id: w.id, name: w.name, note: w.note, price_czk: w.price_czk, done: !w.done } })}>{w.done ? t.reopen : t.bought}</button>
              <button type="button" className={smallButtonClass} disabled={act.isPending} onClick={() => act.mutate({ body: { action: 'wish_delete', id: w.id } })}>{t.remove}</button>
            </span>
          ) : null}
        </div>
      ))}
      {canEdit ? (
        <div className="space-y-3">
          <FormField label={t.fields.name} value={name} maxLength={160} onChange={(e) => setName(e.target.value)} />
          <FormField label={t.estimate} type="number" min={0} value={price} onChange={(e) => setPrice(Math.max(0, Math.floor(Number(e.target.value))))} />
          <button type="button" className={smallButtonClass} disabled={act.isPending || !name.trim()} onClick={() => act.mutate({ body: { action: 'wish', name, note: '', price_czk: price, done: false } }, { onSuccess: () => { setName(''); setPrice(0); } })}>{t.add}</button>
        </div>
      ) : null}
    </EditorCard>
  );
}

function Settings({ config, canEdit }: { config: InvConfig; canEdit: boolean }) {
  const t = useDictionary().admin.inventory;
  const act = useInventoryAction();
  const [form, setForm] = useState(config);
  const set = <K extends keyof InvConfig>(k: K, v: InvConfig[K]) => setForm((f) => ({ ...f, [k]: v }));
  return (
    <EditorCard title={t.sections.settings}>
      <TextArea label={t.hoursCs} value={form.opening_hours_cs} maxLength={500} onChange={(v) => set('opening_hours_cs', v)} />
      <TextArea label={t.hoursEn} value={form.opening_hours_en} maxLength={500} onChange={(v) => set('opening_hours_en', v)} />
      <FormField label={t.pickupLocation} value={form.pickup_location} maxLength={120} onChange={(e) => set('pickup_location', e.target.value)} />
      <FormField label={t.iban} value={form.iban} maxLength={40} onChange={(e) => set('iban', e.target.value)} />
      <FormField label={t.maxLoans} type="number" min={0} max={50} value={form.max_active_loans} onChange={(e) => set('max_active_loans', Math.max(0, Math.floor(Number(e.target.value))))} />
      {canEdit ? <button type="button" className={smallButtonClass} disabled={act.isPending} onClick={() => act.mutate({ body: { action: 'config', config: form } })}>{t.save}</button> : null}
    </EditorCard>
  );
}
