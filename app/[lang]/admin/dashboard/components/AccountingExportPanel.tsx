'use client';

import React, { useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authDownload, authJson } from '@/lib/http/auth-fetch';

const monthStart = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() - 1, 1).toLocaleDateString('sv-SE'); };
const monthEnd = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 0).toLocaleDateString('sv-SE'); };
const field = 'rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm font-bold dark:bg-black dark:border-white/30';
const btn = 'inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-2 text-[10px] font-black uppercase tracking-widest disabled:opacity-50 dark:bg-black';

/** Export dokladů za období do účetnictví: CSV (české účetní programy) a Pohoda XML. */
export default function AccountingExportPanel() {
  const t = useDictionary().accountingExport as Record<string, string>;
  const { showToast } = useToast();
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(monthEnd);
  const [source, setSource] = useState('all');
  const [busy, setBusy] = useState('');
  const [summary, setSummary] = useState<{ count: number; total: number; paid: number; unpaid: number } | null>(null);
  const qs = (format: string) => `/api/admin/billing/accounting-export?${new URLSearchParams({ from, to, source, format })}`;

  const run = async (format: 'csv' | 'pohoda' | 'json') => {
    setBusy(format);
    try {
      if (format === 'json') setSummary((await authJson<{ summary: typeof summary }>(qs('json'))).summary);
      else await authDownload(qs(format), `ucetnictvi-${from}_${to}.${format === 'pohoda' ? 'xml' : 'csv'}`);
    } catch (e) {
      const code = e instanceof Error ? e.message : 'Error';
      showToast(t[`err_${code}`] || code, 'error');
    } finally {
      setBusy('');
    }
  };
  const money = (n: number) => `${n.toLocaleString('cs-CZ', { maximumFractionDigits: 2 })} Kč`;

  return (
    <div className="space-y-3 rounded-[2.5rem] border bg-white p-8 shadow-sm dark:bg-black">
      <h2 className="text-xl font-bold">{t.title}</h2>
      <p className="text-sm text-stone-500">{t.description}</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs font-bold">{t.from}<input type="date" className={`${field} block`} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="text-xs font-bold">{t.to}<input type="date" className={`${field} block`} value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <label className="text-xs font-bold">{t.source}
          <select className={`${field} block`} value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="all">{t.sourceAll}</option>
            <option value="invoices">{t.sourceInvoices}</option>
            <option value="merch">{t.sourceMerch}</option>
          </select>
        </label>
        <button type="button" className={btn} disabled={!!busy} onClick={() => void run('json')}>{busy === 'json' ? <Loader2 size={14} className="animate-spin" /> : null}{t.preview}</button>
        <button type="button" className={btn} disabled={!!busy} onClick={() => void run('csv')}><Download size={14} /> CSV</button>
        <button type="button" className={btn} disabled={!!busy} onClick={() => void run('pohoda')}><Download size={14} /> Pohoda XML</button>
      </div>
      {summary ? (
        <p className="text-sm font-bold">
          {t.docs}: {summary.count} · {t.total}: {money(summary.total)} · {t.paid}: {money(summary.paid)} · {t.unpaid}: {money(summary.unpaid)}
        </p>
      ) : null}
    </div>
  );
}
