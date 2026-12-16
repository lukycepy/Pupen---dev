'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authFetch } from '@/lib/auth-fetch';
import { FIN_CATEGORIES, breakEven, cashflow, money, semesterOf, withoutReversed, type Account, type FinConfig, type Invoice, type Reimbursement, type Tx } from '@/lib/finance';
import { fmt } from '@/lib/format';
import { getSupabase } from '@/lib/supabase';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { EditorCard, StatusPill } from './editor';
import FinForm, { type Field, type Values } from './FinForm';
import { LoadError, Loading } from './shared';

type Row = Record<string, unknown>;
type Data = {
  year: number; canEdit: boolean; viewerId: string; config: FinConfig;
  accounts: Account[]; transactions: Tx[]; invoices: Invoice[]; reimbursements: Reimbursement[];
  recurring: { id: string; name: string; amount: number; period: string; category: string; next_due: string }[];
  budgets: { id: string; event_id: string | null; category: string; planned: number }[];
  grants: { id: string; name: string; provider: string; amount: number; valid_from: string | null; valid_to: string | null }[];
  grantSpend: { id: string; storno_of: string | null; grant_id: string; amount: number; eligible: boolean }[];
  collections: { id: string; title_cs: string; title_en: string; description_cs: string; description_en: string; target: number; is_public: boolean }[];
  credits: { user_id: string; amount: number }[];
  locked: { month: string }[];
  eventCash: { event_id: string; before_amount: number; revenue: number; deposited: number; ticket_price: number; unit_cost: number; note: string }[];
  events: { id: string; title: string }[];
  pending: { id: string; full_name: string; amount_czk: number; variable_symbol: string | null; user_id: string | null }[];
  refunds: { id: string; full_name: string; refund_due_czk: number; user_id: string | null }[];
  people: { id: string; full_name: string }[];
  partners: { id: string; name: string }[];
};
const SECTIONS = ['overview', 'transactions', 'payments', 'invoices', 'claims', 'budget', 'registers'] as const;
type Section = (typeof SECTIONS)[number];
const box = 'space-y-2 rounded-xl border-2 border-black p-3 text-sm font-medium text-black dark:border-white dark:text-white';
const line = 'flex flex-wrap items-center justify-between gap-2';
const sum = (rows: Row[], key: string) => rows.reduce((s, r) => s + Number(r[key] ?? 0), 0);

async function authDownload(url: string, name: string) {
  const { data } = await getSupabase().auth.getSession();
  const res = await fetch(url, { headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}` } });
  if (!res.ok) throw new Error(String(res.status));
  const href = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  a.click();
  URL.revokeObjectURL(href);
}

/** Finance spolku. Čtení = revizní komise (view), zápis = pokladník (edit). */
export default function FinanceTab() {
  const t = useDictionary().admin.finance;
  const lang = useLang();
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const client = useQueryClient();
  const [section, setSection] = useState<Section>('overview');
  const [year, setYear] = useState(() => new Date().getFullYear());
  const key = ['admin', 'finance', year];
  const query = useQuery({ queryKey: key, queryFn: () => authFetch<Data>(`/api/admin/finance?year=${year}`) });
  const mutation = useMutation({
    mutationFn: ({ url = '/api/admin/finance', body }: { url?: string; body: unknown }) => authFetch<Row>(url, { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: () => {
      showToast(t.saved, 'success');
      void client.invalidateQueries({ queryKey: ['admin', 'finance'] });
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  const data = { ...query.data, grantSpend: withoutReversed(query.data.grantSpend) };
  // Přehledy a rozpočty počítají bez storen; seznam transakcí ukazuje všechno.
  const live = { ...data, transactions: withoutReversed(data.transactions) };
  const post = (body: unknown, done?: () => void) => mutation.mutate({ body }, { onSuccess: done });
  const download = (url: string, name: string) => void authDownload(url, name).catch(() => showToast(t.exportError, 'error'));
  const openDoc = async (path: string) => {
    const res = await authFetch<{ url: string }>(`/api/admin/finance/upload?path=${encodeURIComponent(path)}`);
    window.open(res.url, '_blank', 'noopener');
  };
  const upload = async (target: 'tx' | 'invoice', id: string, file?: File) => {
    if (!file) return;
    const body = new FormData();
    body.set('target', target);
    body.set('id', id);
    body.set('file', file);
    const { data: auth } = await getSupabase().auth.getSession();
    const res = await fetch('/api/admin/finance/upload', { method: 'POST', headers: { Authorization: `Bearer ${auth.session?.access_token ?? ''}` }, body });
    showToast(res.ok ? t.saved : t.uploadError, res.ok ? 'success' : 'error');
    void client.invalidateQueries({ queryKey: key });
  };
  const props = { data, post, busy: mutation.isPending, download, openDoc, upload, importStatement: (body: unknown) => mutation.mutate({ url: '/api/admin/finance/import', body }, { onSuccess: (r) => showToast(fmt(t.imported, r as Record<string, number>), 'success') }) };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        {SECTIONS.map((s) => (
          <button key={s} type="button" aria-pressed={section === s} className={`${smallButtonClass} ${section === s ? 'ring-2 ring-green-500' : ''}`} onClick={() => setSection(s)}>
            {t.sections[s]}
          </button>
        ))}
        <label className="ml-auto text-xs font-black uppercase text-black dark:text-white">
          {t.year}{' '}
          <input type="number" min={2000} max={2100} value={year} onChange={(e) => setYear(Number(e.target.value) || year)} className="w-24 rounded-xl border-2 border-black bg-white px-2 py-1 dark:border-white dark:bg-black" />
        </label>
        <Link href={`/${lang}/admin/finance/zprava?year=${year}`} className={smallButtonClass}>{t.report}</Link>
      </div>
      {section === 'overview' ? <Overview {...props} data={live} /> : null}
      {section === 'transactions' ? <Transactions {...props} /> : null}
      {section === 'payments' ? <Payments {...props} /> : null}
      {section === 'invoices' ? <Invoices {...props} /> : null}
      {section === 'claims' ? <Claims {...props} /> : null}
      {section === 'budget' ? <Budget {...props} data={live} /> : null}
      {section === 'registers' ? <Registers {...props} /> : null}
    </div>
  );
}

type Props = {
  data: Data;
  post: (body: unknown, done?: () => void) => void;
  busy: boolean;
  download: (url: string, name: string) => void;
  openDoc: (path: string) => Promise<void>;
  upload: (target: 'tx' | 'invoice', id: string, file?: File) => Promise<void>;
  importStatement: (body: unknown) => void;
};

function Act({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) {
  return <button type="button" className={smallButtonClass} disabled={disabled} onClick={onClick}>{label}</button>;
}

function useOptions(data: Data) {
  const t = useDictionary().admin.finance;
  const none = [{ value: '', label: '—' }];
  return {
    categories: FIN_CATEGORIES.map((c) => ({ value: c, label: t.categories[c] })),
    accounts: [...none, ...data.accounts.filter((a) => a.active).map((a) => ({ value: a.id, label: a.name }))],
    events: [...none, ...data.events.map((e) => ({ value: e.id, label: e.title }))],
    grants: [...none, ...data.grants.map((g) => ({ value: g.id, label: g.name }))],
    collections: [...none, ...data.collections.map((c) => ({ value: c.id, label: c.title_cs }))],
  };
}

function Bars({ rows }: { rows: [string, { income: number; expense: number }][] }) {
  const t = useDictionary().admin.finance;
  const max = Math.max(1, ...rows.flatMap(([, v]) => [v.income, v.expense]));
  return (
    <ul className="space-y-2">
      {rows.map(([name, v]) => (
        <li key={name} className="text-xs font-bold text-black dark:text-white">
          {name} · {t.income} {money(v.income)} · {t.expense} {money(v.expense)}
          <span aria-hidden="true" className="mt-1 block h-2 rounded bg-green-600 dark:bg-green-500" style={{ width: `${(v.income / max) * 100}%` }} />
          <span aria-hidden="true" className="mt-0.5 block h-2 rounded bg-black dark:bg-white" style={{ width: `${(v.expense / max) * 100}%` }} />
        </li>
      ))}
    </ul>
  );
}

function Overview({ data }: Props) {
  const t = useDictionary().admin.finance;
  const side = data.transactions.filter((x) => x.activity === 'side' && x.amount > 0 && x.donation !== 'in_kind').reduce((s, x) => s + Number(x.amount), 0);
  const it = data.transactions.filter((x) => x.category === 'it').reduce((s, x) => s - Number(x.amount), 0);
  const itPlanned = data.recurring.filter((r) => r.category === 'it').reduce((s, r) => s + Number(r.amount) * (r.period === 'monthly' ? 12 : 1), 0);
  const receivables = [...data.invoices.filter((i) => i.direction === 'issued' && i.status === 'open').map((i) => `${i.party_name}: ${money(Number(i.amount))} (${i.due_on})`), ...data.pending.map((p) => `${p.full_name}: ${money(Number(p.amount_czk))}`)];
  const payables = [
    ...data.invoices.filter((i) => i.direction === 'received' && i.status === 'open').map((i) => `${i.party_name}: ${money(Number(i.amount))} (${i.due_on})`),
    ...data.reimbursements.filter((r) => ['submitted', 'treasurer', 'approved'].includes(r.status)).map((r) => `${r.claimant_name}: ${money(Number(r.amount))}`),
    ...data.refunds.map((r) => `${r.full_name}: ${money(Number(r.refund_due_czk))}`),
  ];
  return (
    <>
      <EditorCard title={t.balances}>
        {data.accounts.map((a) => <p key={a.id} className={`${box} ${line}`}><span>{a.name}</span><strong>{money(a.balance ?? 0)}</strong></p>)}
        <p className="text-sm font-bold text-black dark:text-white">{fmt(t.vat, { turnover: money(side), limit: money(data.config.vat_limit) })}</p>
        {side >= data.config.vat_limit * 0.8 ? <StatusPill tone="red">{t.vatWarning}</StatusPill> : null}
        <p className="text-sm font-bold text-black dark:text-white">{fmt(t.itCost, { spent: money(it), planned: money(itPlanned) })}</p>
      </EditorCard>
      <EditorCard title={t.cashflowMonths}><Bars rows={cashflow(data.transactions, (d) => d.slice(0, 7))} /></EditorCard>
      <EditorCard title={t.cashflowSemesters}><Bars rows={cashflow(data.transactions, semesterOf)} /></EditorCard>
      <EditorCard title={t.receivables}>{receivables.length ? receivables.map((r, i) => <p key={i} className="text-sm font-medium text-black dark:text-white">{r}</p>) : <p className="text-sm">{t.nothing}</p>}</EditorCard>
      <EditorCard title={t.payables}>{payables.length ? payables.map((r, i) => <p key={i} className="text-sm font-medium text-black dark:text-white">{r}</p>) : <p className="text-sm">{t.nothing}</p>}</EditorCard>
    </>
  );
}

function Transactions({ data, post, busy, download, openDoc, upload, importStatement }: Props) {
  const t = useDictionary().admin.finance;
  const o = useOptions(data);
  const [editing, setEditing] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [period, setPeriod] = useState(String(data.year));
  const [imp, setImp] = useState({ account_id: '', format: 'csv' });
  const classification: Field[] = [
    { key: 'category', label: t.category, type: 'select', options: o.categories },
    { key: 'activity', label: t.activity, type: 'select', options: [{ value: 'main', label: t.activities.main }, { value: 'side', label: t.activities.side }] },
    { key: 'event_id', label: t.event, type: 'select', options: o.events },
    { key: 'project', label: t.project },
    { key: 'grant_id', label: t.grant, type: 'select', options: o.grants },
    { key: 'eligible', label: t.eligible, type: 'check' },
    { key: 'collection_id', label: t.collection, type: 'select', options: o.collections },
    { key: 'donation', label: t.donation, type: 'select', options: [{ value: '', label: '—' }, ...(['money', 'in_kind', 'sponsorship'] as const).map((d) => ({ value: d, label: t.donations[d] }))] },
  ];
  const empty: Values = { category: 'other', activity: 'main', event_id: null, project: '', grant_id: null, eligible: false, collection_id: null, donation: null };
  const rows = data.transactions.filter((x) => `${x.description} ${x.counterparty} ${x.vs} ${x.doc_number}`.toLowerCase().includes(filter.toLowerCase()));
  return (
    <>
      <EditorCard title={t.exports}>
        <label className="block text-xs font-black uppercase text-black dark:text-white">{t.period}<input value={period} onChange={(e) => setPeriod(e.target.value)} className="ml-2 w-28 rounded-xl border-2 border-black bg-white px-2 py-1 dark:border-white dark:bg-black" /></label>
        <div className="flex flex-wrap gap-2">
          <Act label={t.exportCsv} onClick={() => download(`/api/admin/finance/export?type=csv&period=${period}`, `pohyby-${period}.csv`)} />
          <Act label={t.exportZip} onClick={() => download(`/api/admin/finance/export?type=zip&period=${period}`, `uzaverka-${period}.zip`)} />
        </div>
      </EditorCard>
      {data.canEdit ? (
        <>
          <EditorCard title={t.newTx}>
            <FinForm
              busy={busy}
              submit={t.save}
              initial={{ ...empty, account_id: null, booked_on: null, amount: '', description: '', counterparty: '', vs: '' }}
              fields={[{ key: 'account_id', label: t.account, type: 'select', options: o.accounts }, { key: 'booked_on', label: t.date, type: 'date' }, { key: 'amount', label: t.signedAmount, type: 'number' }, { key: 'description', label: t.description }, { key: 'counterparty', label: t.counterparty }, { key: 'vs', label: t.vs }, ...classification]}
              onSubmit={(row, reset) => post({ action: 'tx', row }, reset)}
            />
          </EditorCard>
          <EditorCard title={t.importTitle} hint={t.importHint}>
            <div className="flex flex-wrap gap-2">
              <select aria-label={t.account} value={imp.account_id} onChange={(e) => setImp({ ...imp, account_id: e.target.value })} className="rounded-xl border-2 border-black bg-white px-2 py-1 text-sm dark:border-white dark:bg-black">
                {o.accounts.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
              </select>
              <select aria-label={t.format} value={imp.format} onChange={(e) => setImp({ ...imp, format: e.target.value })} className="rounded-xl border-2 border-black bg-white px-2 py-1 text-sm dark:border-white dark:bg-black">
                {['csv', 'gpc', 'mt940'].map((f) => <option key={f} value={f}>{f.toUpperCase()}</option>)}
              </select>
              <input type="file" aria-label={t.importTitle} disabled={!imp.account_id || busy} onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                const bytes = await file.arrayBuffer();
                // Výpisy českých bank bývají ve Windows-1250.
                let content = new TextDecoder('utf-8').decode(bytes);
                if (content.includes('�')) content = new TextDecoder('windows-1250').decode(bytes);
                importStatement({ ...imp, content });
              }} />
            </div>
          </EditorCard>
        </>
      ) : null}
      <EditorCard title={t.sections.transactions}>
        <input aria-label={t.search} placeholder={t.search} value={filter} onChange={(e) => setFilter(e.target.value)} className="w-full rounded-xl border-2 border-black bg-white px-3 py-2 text-sm dark:border-white dark:bg-black" />
        {rows.slice(0, 200).map((x) => (
          <div key={x.id} className={box}>
            <p className={line}>
              <span>{x.booked_on} · {x.doc_number} {x.description || x.counterparty} {x.vs ? `· VS ${x.vs}` : ''} · {t.categories[x.category as keyof typeof t.categories] ?? x.category}</span>
              <strong>{money(Number(x.amount))}</strong>
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {x.attachments.map((p, i) => <Act key={p} label={fmt(t.attachment, { n: i + 1 })} onClick={() => void openDoc(p)} />)}
              {data.canEdit ? (
                <>
                  <input type="file" aria-label={t.addAttachment} accept="image/*,application/pdf" className="max-w-56 text-xs" onChange={(e) => void upload('tx', x.id, e.target.files?.[0])} />
                  <Act label={t.classify} onClick={() => setEditing(editing === x.id ? null : x.id)} />
                  {!x.storno_of ? <Act label={t.storno} disabled={busy} onClick={() => window.confirm(t.stornoConfirm) && post({ action: 'storno', id: x.id })} /> : null}
                </>
              ) : null}
            </div>
            {editing === x.id ? (
              <FinForm busy={busy} submit={t.save} cancel={t.cancel} onCancel={() => setEditing(null)} fields={classification} initial={Object.fromEntries(Object.keys(empty).map((k) => [k, x[k as keyof Tx] as string]))} onSubmit={(row) => post({ action: 'classify', id: x.id, row }, () => setEditing(null))} />
            ) : null}
          </div>
        ))}
      </EditorCard>
    </>
  );
}

function Payments({ data, post, busy }: Props) {
  const t = useDictionary().admin.finance;
  const o = useOptions(data);
  const [target, setTarget] = useState<Record<string, string>>({});
  const [refundAccount, setRefundAccount] = useState('');
  const unmatched = data.transactions.filter((x) => x.amount > 0 && !x.match_type && ['import', 'fio', 'email'].includes(x.source));
  const off = data.transactions.filter((x) => Number(x.match_diff) !== 0);
  const openInvoices = data.invoices.filter((i) => i.direction === 'issued' && i.status === 'open');
  const credit = (userId: string | null) => data.credits.filter((c) => c.user_id === userId).reduce((s, c) => s + Number(c.amount), 0);
  return (
    <>
      <EditorCard title={t.unmatched}>
        {unmatched.length ? null : <p className="text-sm">{t.nothing}</p>}
        {unmatched.map((x) => (
          <div key={x.id} className={`${box} ${line}`}>
            <span>{x.booked_on} · {money(Number(x.amount))} · VS {x.vs || '—'} · {x.counterparty}</span>
            {data.canEdit ? (
              <span className="flex flex-wrap gap-2">
                <select aria-label={t.matchWith} value={target[x.id] ?? ''} onChange={(e) => setTarget({ ...target, [x.id]: e.target.value })} className="max-w-64 rounded-xl border-2 border-black bg-white px-2 text-xs dark:border-white dark:bg-black">
                  <option value="">—</option>
                  {data.pending.map((p) => <option key={p.id} value={`registration:${p.id}`}>{p.full_name} · {money(Number(p.amount_czk))}</option>)}
                  {openInvoices.map((i) => <option key={i.id} value={`invoice:${i.id}`}>{i.number} · {money(Number(i.amount))}</option>)}
                </select>
                <Act label={t.match} disabled={busy || !target[x.id]} onClick={() => post({ action: 'match', id: x.id, target: target[x.id].split(':')[0], target_id: target[x.id].split(':')[1] })} />
              </span>
            ) : null}
          </div>
        ))}
      </EditorCard>
      <EditorCard title={t.differences}>
        {off.length ? null : <p className="text-sm">{t.nothing}</p>}
        {off.map((x) => (
          <div key={x.id} className={`${box} ${line}`}>
            <span>{x.counterparty || x.vs} · {Number(x.match_diff) > 0 ? t.overpaid : t.underpaid} {money(Math.abs(Number(x.match_diff)))}</span>
            {data.canEdit ? (
              <span className="flex gap-2">
                {Number(x.match_diff) > 0 ? (
                  <>
                    <Act label={t.toCredit} disabled={busy} onClick={() => post({ action: 'overpay', id: x.id, to: 'credit' })} />
                    <Act label={t.refundDiff} disabled={busy} onClick={() => post({ action: 'overpay', id: x.id, to: 'refund' })} />
                  </>
                ) : (
                  <Act label={t.notify} disabled={busy} onClick={() => post({ action: 'underpaid', id: x.id })} />
                )}
              </span>
            ) : null}
          </div>
        ))}
      </EditorCard>
      <EditorCard title={t.refundsTitle}>
        <select aria-label={t.account} value={refundAccount} onChange={(e) => setRefundAccount(e.target.value)} className="rounded-xl border-2 border-black bg-white px-2 py-1 text-sm dark:border-white dark:bg-black">
          {o.accounts.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
        </select>
        {data.refunds.length ? null : <p className="text-sm">{t.nothing}</p>}
        {data.refunds.map((r) => (
          <div key={r.id} className={`${box} ${line}`}>
            <span>{r.full_name} · {money(Number(r.refund_due_czk))}</span>
            {data.canEdit ? (
              <span className="flex gap-2">
                <Act label={t.refundToAccount} disabled={busy || !refundAccount} onClick={() => { const reason = window.prompt(t.reason); if (reason) post({ action: 'refund', registration_id: r.id, to: 'account', account_id: refundAccount, reason }); }} />
                {r.user_id ? <Act label={t.toCredit} disabled={busy} onClick={() => { const reason = window.prompt(t.reason); if (reason) post({ action: 'refund', registration_id: r.id, to: 'credit', account_id: null, reason }); }} /> : null}
              </span>
            ) : null}
          </div>
        ))}
      </EditorCard>
      <EditorCard title={t.creditTitle}>
        {data.pending.filter((p) => credit(p.user_id) >= Number(p.amount_czk)).map((p) => (
          <div key={p.id} className={`${box} ${line}`}>
            <span>{p.full_name} · {money(Number(p.amount_czk))} · {fmt(t.creditBalance, { amount: money(credit(p.user_id)) })}</span>
            {data.canEdit ? <Act label={t.payByCredit} disabled={busy} onClick={() => post({ action: 'credit_apply', registration_id: p.id })} /> : null}
          </div>
        ))}
        <p className="text-sm font-bold text-black dark:text-white">{fmt(t.creditTotal, { amount: money(sum(data.credits, 'amount')) })}</p>
      </EditorCard>
    </>
  );
}

function Invoices({ data, post, busy, download, openDoc, upload }: Props) {
  const t = useDictionary().admin.finance;
  const lang = useLang();
  const o = useOptions(data);
  const [account, setAccount] = useState('');
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      {data.canEdit ? (
        <EditorCard title={t.newInvoice}>
          <FinForm
            busy={busy}
            submit={t.save}
            initial={{ direction: 'issued', number: '', partner_id: null, party_name: '', party_email: '', party_ico: '', party_account: '', description: '', amount: '', issued_on: null, due_on: null, vs: '', event_id: null }}
            fields={[
              { key: 'direction', label: t.direction, type: 'select', options: [{ value: 'issued', label: t.directions.issued }, { value: 'received', label: t.directions.received }] },
              { key: 'number', label: t.number },
              { key: 'partner_id', label: t.partner, type: 'select', options: [{ value: '', label: '—' }, ...data.partners.map((p) => ({ value: p.id, label: p.name }))] },
              { key: 'party_name', label: t.counterparty },
              { key: 'party_email', label: t.email },
              { key: 'party_ico', label: t.ico },
              { key: 'party_account', label: t.accountNumber },
              { key: 'description', label: t.description },
              { key: 'amount', label: t.amount, type: 'number' },
              { key: 'issued_on', label: t.issuedOn, type: 'date' },
              { key: 'due_on', label: t.dueOn, type: 'date' },
              { key: 'vs', label: t.vs },
              { key: 'event_id', label: t.event, type: 'select', options: o.events },
            ]}
            onSubmit={(row, reset) => post({ action: 'invoice', row }, reset)}
          />
        </EditorCard>
      ) : null}
      <EditorCard title={t.sections.invoices}>
        <div className="flex flex-wrap gap-2">
          <select aria-label={t.account} value={account} onChange={(e) => setAccount(e.target.value)} className="rounded-xl border-2 border-black bg-white px-2 py-1 text-sm dark:border-white dark:bg-black">
            {o.accounts.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
          </select>
          <Act label={t.sepa} disabled={!account} onClick={() => download(`/api/admin/finance/export?type=sepa&account=${account}`, 'prikaz.xml')} />
        </div>
        {data.invoices.map((i) => (
          <div key={i.id} className={box}>
            <p className={line}>
              <span>{t.directions[i.direction]} {i.number} · {i.party_name} · {t.dueOn} {i.due_on}</span>
              <span className="flex items-center gap-2"><strong>{money(Number(i.amount))}</strong><StatusPill tone={i.status === 'paid' ? 'green' : i.status === 'open' && i.due_on < today ? 'red' : 'neutral'}>{t.invoiceStatuses[i.status]}</StatusPill></span>
            </p>
            <div className="flex flex-wrap gap-2">
              {i.direction === 'issued' ? <Link href={`/${lang}/admin/finance/faktura/${i.id}`} className={smallButtonClass}>{t.print}</Link> : null}
              {i.attachments.map((p, n) => <Act key={p} label={fmt(t.attachment, { n: n + 1 })} onClick={() => void openDoc(p)} />)}
              {data.canEdit ? <input type="file" aria-label={t.addAttachment} accept="image/*,application/pdf" className="max-w-56 text-xs" onChange={(e) => void upload('invoice', i.id, e.target.files?.[0])} /> : null}
              {data.canEdit && i.status === 'open' ? (
                <>
                  {i.direction === 'issued' && i.party_email ? <Act label={t.send} disabled={busy} onClick={() => post({ action: 'invoice_send', id: i.id })} /> : null}
                  <Act label={t.markPaid} disabled={busy || !account} onClick={() => post({ action: 'invoice_status', id: i.id, status: 'paid', account_id: account })} />
                  <Act label={t.cancelInvoice} disabled={busy} onClick={() => post({ action: 'invoice_status', id: i.id, status: 'cancelled', account_id: null })} />
                </>
              ) : null}
            </div>
          </div>
        ))}
      </EditorCard>
    </>
  );
}

function Claims({ data, post, busy, download, openDoc }: Props) {
  const t = useDictionary().admin.finance;
  const o = useOptions(data);
  const [account, setAccount] = useState('');
  const decide = (r: Reimbursement, decision: string, extra: Row = {}) => post({ action: 'reimbursement', id: r.id, decision, account_id: account || null, ...extra });
  const dupKey = (r: Reimbursement) => `${r.amount}|${r.spent_on}`;
  return (
    <EditorCard title={t.sections.claims} hint={t.claimsHint}>
      <div className="flex flex-wrap gap-2">
        <select aria-label={t.account} value={account} onChange={(e) => setAccount(e.target.value)} className="rounded-xl border-2 border-black bg-white px-2 py-1 text-sm dark:border-white dark:bg-black">
          {o.accounts.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
        </select>
        <Act label={t.sepa} disabled={!account} onClick={() => download(`/api/admin/finance/export?type=sepa&account=${account}`, 'prikaz.xml')} />
      </div>
      {data.reimbursements.length ? null : <p className="text-sm">{t.nothing}</p>}
      {data.reimbursements.map((r) => (
        <div key={r.id} className={box}>
          <p className={line}>
            <span>{r.claimant_name} · {t.claimKinds[r.kind]} · {r.spent_on}{r.km ? ` · ${r.km} km` : ''} · {r.account_number} · {r.note}</span>
            <span className="flex items-center gap-2"><strong>{money(Number(r.amount))}</strong><StatusPill tone={r.status === 'paid' || r.status === 'settled' ? 'green' : 'amber'}>{t.claimStatuses[r.status]}</StatusPill></span>
          </p>
          {data.reimbursements.some((x) => x.id !== r.id && x.status !== 'rejected' && dupKey(x) === dupKey(r)) ? <StatusPill tone="red">{t.duplicate}</StatusPill> : null}
          <div className="flex flex-wrap gap-2">
            {r.receipts.map((p, n) => <Act key={p} label={fmt(t.attachment, { n: n + 1 })} onClick={() => void openDoc(p)} />)}
            {data.canEdit && r.user_id !== data.viewerId && (r.status === 'submitted' || r.status === 'treasurer') ? (
              <>
                <Act label={r.status === 'submitted' ? t.approveTreasurer : t.approveChair} disabled={busy} onClick={() => decide(r, 'approve')} />
                <Act label={t.reject} disabled={busy} onClick={() => decide(r, 'reject')} />
              </>
            ) : null}
            {data.canEdit && r.status === 'approved' && r.user_id !== data.viewerId ? <Act label={t.pay} disabled={busy || !account} onClick={() => decide(r, 'pay')} /> : null}
            {data.canEdit && r.status === 'paid' && r.kind === 'advance' ? (
              <Act label={t.settle} disabled={busy || !account} onClick={() => { const spent = window.prompt(t.settlePrompt); if (spent !== null && spent.trim() && Number.isFinite(Number(spent.replace(',', '.')))) decide(r, 'settle', { settled_amount: Number(spent.replace(',', '.')) }); }} />
            ) : null}
          </div>
        </div>
      ))}
    </EditorCard>
  );
}

function Budget({ data, post, busy }: Props) {
  const t = useDictionary().admin.finance;
  const o = useOptions(data);
  const [eventId, setEventId] = useState('');
  const spent = (category: string, ev: string) => data.transactions.filter((x) => x.category === category && (!ev || x.event_id === ev) && x.amount < 0).reduce((s, x) => s - Number(x.amount), 0);
  const budgets = data.budgets.filter((b) => (b.event_id ?? '') === eventId);
  const eventTx = data.transactions.filter((x) => x.event_id === eventId);
  const cash = data.eventCash.find((c) => c.event_id === eventId);
  const fixed = Math.max(sum(budgets, 'planned'), eventTx.filter((x) => x.amount < 0).reduce((s, x) => s - Number(x.amount), 0));
  const needed = cash ? breakEven(fixed, Number(cash.ticket_price), Number(cash.unit_cost)) : null;
  return (
    <>
      <EditorCard title={t.sections.budget}>
        <select aria-label={t.event} value={eventId} onChange={(e) => setEventId(e.target.value)} className="w-full rounded-xl border-2 border-black bg-white px-3 py-2 text-sm dark:border-white dark:bg-black">
          <option value="">{fmt(t.wholeYear, { year: data.year })}</option>
          {data.events.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}
        </select>
        {budgets.map((b) => {
          const used = spent(b.category, eventId);
          const planned = Number(b.planned);
          return (
            <div key={b.id} className={box}>
              <p className={line}><span>{t.categories[b.category as keyof typeof t.categories]}</span><strong>{money(used)} / {money(planned)}</strong></p>
              <span aria-hidden="true" className={`block h-2 rounded ${used > planned ? 'bg-red-600' : 'bg-green-600 dark:bg-green-500'}`} style={{ width: `${Math.min(100, planned ? (used / planned) * 100 : 100)}%` }} />
              {used > planned ? <StatusPill tone="red">{t.over}</StatusPill> : null}
            </div>
          );
        })}
        {eventId ? <p className="text-sm font-bold text-black dark:text-white">{fmt(t.eventResult, { income: money(eventTx.filter((x) => x.amount > 0).reduce((s, x) => s + Number(x.amount), 0)), expense: money(eventTx.filter((x) => x.amount < 0).reduce((s, x) => s - Number(x.amount), 0)) })}</p> : null}
        {data.canEdit ? (
          <FinForm key={eventId} busy={busy} submit={t.save} initial={{ category: 'other', planned: '' }} fields={[{ key: 'category', label: t.category, type: 'select', options: o.categories }, { key: 'planned', label: t.planned, type: 'number' }]} onSubmit={(v, reset) => post({ action: 'budget', row: { ...v, year: data.year, event_id: eventId || null } }, reset)} />
        ) : null}
      </EditorCard>
      {eventId ? (
        <EditorCard title={t.eventCash}>
          {cash ? <p className="text-sm font-bold text-black dark:text-white">{needed === null ? t.neverBreakEven : fmt(t.breakEven, { n: needed })}</p> : null}
          {data.canEdit ? (
            <FinForm
              key={`${eventId}-${cash ? 'x' : 'n'}`}
              busy={busy}
              submit={t.save}
              initial={{ before_amount: Number(cash?.before_amount ?? 0), revenue: Number(cash?.revenue ?? 0), deposited: Number(cash?.deposited ?? 0), ticket_price: Number(cash?.ticket_price ?? 0), unit_cost: Number(cash?.unit_cost ?? 0), note: cash?.note ?? '' }}
              fields={[{ key: 'before_amount', label: t.cashBefore, type: 'number' }, { key: 'revenue', label: t.cashRevenue, type: 'number' }, { key: 'deposited', label: t.cashDeposited, type: 'number' }, { key: 'ticket_price', label: t.ticketPrice, type: 'number' }, { key: 'unit_cost', label: t.unitCost, type: 'number' }, { key: 'note', label: t.note }]}
              onSubmit={(v) => post({ action: 'event_cash', row: { ...v, event_id: eventId } })}
            />
          ) : null}
        </EditorCard>
      ) : null}
    </>
  );
}

/** Evidence: účty, granty, sbírky, opakované náklady, uzávěrky a nastavení. */
function Registers({ data, post, busy }: Props) {
  const t = useDictionary().admin.finance;
  const o = useOptions(data);
  const [edit, setEdit] = useState<{ kind: string; id?: string; values: Values } | null>(null);
  const forms: { kind: 'account' | 'grant' | 'collection' | 'recurring'; rows: Row[]; label: (r: Row) => string; fields: Field[]; empty: Values }[] = [
    {
      kind: 'account', rows: data.accounts as unknown as Row[], label: (r) => `${r.name} · ${r.account_number || r.iban || ''}`,
      empty: { name: '', kind: 'bank', account_number: '', iban: '', opening_balance: 0, active: true },
      fields: [{ key: 'name', label: t.name }, { key: 'kind', label: t.kind, type: 'select', options: [{ value: 'bank', label: t.kinds.bank }, { value: 'cash', label: t.kinds.cash }] }, { key: 'account_number', label: t.accountNumber }, { key: 'iban', label: t.iban }, { key: 'opening_balance', label: t.opening, type: 'number' }, { key: 'active', label: t.active, type: 'check' }],
    },
    {
      kind: 'grant', rows: data.grants as unknown as Row[],
      label: (r) => `${r.name} (${r.provider}) · ${fmt(t.grantDrawn, { used: money(-data.grantSpend.filter((s) => s.grant_id === r.id && s.eligible && s.amount < 0).reduce((a, s) => a + Number(s.amount), 0)), total: money(Number(r.amount)) })}`,
      empty: { name: '', provider: 'FAPPZ', amount: '', valid_from: null, valid_to: null },
      fields: [{ key: 'name', label: t.name }, { key: 'provider', label: t.provider }, { key: 'amount', label: t.amount, type: 'number' }, { key: 'valid_from', label: t.from, type: 'date' }, { key: 'valid_to', label: t.to, type: 'date' }],
    },
    {
      kind: 'collection', rows: data.collections as unknown as Row[], label: (r) => `${r.title_cs} · ${money(Number(r.target))}`,
      empty: { title_cs: '', title_en: '', description_cs: '', description_en: '', target: '', is_public: false },
      fields: [{ key: 'title_cs', label: t.titleCs }, { key: 'title_en', label: t.titleEn }, { key: 'description_cs', label: t.descriptionCs, type: 'textarea' }, { key: 'description_en', label: t.descriptionEn, type: 'textarea' }, { key: 'target', label: t.target, type: 'number' }, { key: 'is_public', label: t.isPublic, type: 'check' }],
    },
    {
      kind: 'recurring', rows: data.recurring as unknown as Row[], label: (r) => `${r.name} · ${money(Number(r.amount))} · ${r.next_due}`,
      empty: { name: '', amount: '', period: 'yearly', category: 'it', next_due: null },
      fields: [{ key: 'name', label: t.name }, { key: 'amount', label: t.amount, type: 'number' }, { key: 'period', label: t.periodicity, type: 'select', options: [{ value: 'monthly', label: t.periods.monthly }, { value: 'yearly', label: t.periods.yearly }] }, { key: 'category', label: t.category, type: 'select', options: o.categories }, { key: 'next_due', label: t.dueOn, type: 'date' }],
    },
  ];
  const [bookAccount, setBookAccount] = useState('');
  const [month, setMonth] = useState('');
  return (
    <>
      {forms.map((f) => (
        <EditorCard key={f.kind} title={t.registers[f.kind]}>
          {f.rows.map((r) => (
            <div key={String(r.id)} className={`${box} ${line}`}>
              <span>{f.label(r)}</span>
              {data.canEdit ? (
                <span className="flex gap-2">
                  {f.kind === 'recurring' ? <Act label={t.book} disabled={busy || !bookAccount} onClick={() => post({ action: 'recurring_book', id: r.id, account_id: bookAccount })} /> : null}
                  <Act label={t.edit} onClick={() => setEdit({ kind: f.kind, id: String(r.id), values: Object.fromEntries(Object.keys(f.empty).map((k) => [k, typeof f.empty[k] === 'number' || ['amount', 'target'].includes(k) ? Number(r[k]) : (r[k] as string)])) })} />
                </span>
              ) : null}
            </div>
          ))}
          {f.kind === 'recurring' && data.canEdit ? (
            <select aria-label={t.account} value={bookAccount} onChange={(e) => setBookAccount(e.target.value)} className="rounded-xl border-2 border-black bg-white px-2 py-1 text-sm dark:border-white dark:bg-black">
              {o.accounts.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
            </select>
          ) : null}
          {data.canEdit ? (
            edit?.kind === f.kind ? (
              <FinForm key={edit.id} busy={busy} submit={t.save} cancel={t.cancel} onCancel={() => setEdit(null)} fields={f.fields} initial={edit.values} onSubmit={(row) => post({ action: f.kind, id: edit.id, row }, () => setEdit(null))} />
            ) : (
              <Act label={t.add} onClick={() => setEdit({ kind: f.kind, values: f.empty })} />
            )
          ) : null}
        </EditorCard>
      ))}
      <EditorCard title={t.locking} hint={t.lockingHint}>
        {data.locked.map((l) => (
          <p key={l.month} className={`${box} ${line}`}>
            {l.month.slice(0, 7)}
            {data.canEdit ? <Act label={t.unlock} disabled={busy} onClick={() => post({ action: 'lock', month: l.month.slice(0, 7), locked: false })} /> : null}
          </p>
        ))}
        {data.canEdit ? (
          <div className="flex gap-2">
            <input type="month" aria-label={t.locking} value={month} onChange={(e) => setMonth(e.target.value)} className="rounded-xl border-2 border-black bg-white px-2 py-1 text-sm dark:border-white dark:bg-black" />
            <Act label={t.lock} disabled={busy || !month} onClick={() => post({ action: 'lock', month, locked: true })} />
          </div>
        ) : null}
      </EditorCard>
      {data.canEdit ? (
        <EditorCard title={t.settings}>
          <FinForm
            busy={busy}
            submit={t.save}
            initial={{ emails: data.config.treasurer_emails.join(', '), chair_user_id: data.config.chair_user_id, vat_limit: data.config.vat_limit, travel_rate: data.config.travel_rate, creditor_name: data.config.creditor_name }}
            fields={[{ key: 'emails', label: t.treasurerEmails }, { key: 'chair_user_id', label: t.chair, type: 'select', options: [{ value: '', label: '—' }, ...data.people.map((p) => ({ value: p.id, label: p.full_name }))] }, { key: 'vat_limit', label: t.vatLimit, type: 'number' }, { key: 'travel_rate', label: t.travelRate, type: 'number' }, { key: 'creditor_name', label: t.creditorName }]}
            onSubmit={({ emails, ...rest }) => post({ action: 'config', config: { ...rest, treasurer_emails: String(emails).split(',').map((e) => e.trim()).filter(Boolean) } })}
          />
        </EditorCard>
      ) : null}
    </>
  );
}
