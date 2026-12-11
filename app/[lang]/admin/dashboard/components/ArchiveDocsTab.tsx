'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Loader2 } from 'lucide-react';
import { useToast } from '@/app/context/ToastContext';
import { authJson } from '@/lib/http/auth-fetch';
import { ARCHIVE_CATEGORIES, ARCHIVE_CATEGORY_LABELS, ARCHIVE_VISIBILITIES, ARCHIVE_VISIBILITY_LABELS } from '@/lib/ops/inventory';
import AdminModuleHeader from './ui/AdminModuleHeader';

type Doc = { id: string; title: string; category: string; year: number; visibility: string; file_url: string; description: string | null };

const btn = 'inline-flex items-center rounded-xl px-3 py-2 text-[10px] font-black uppercase tracking-widest border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-50';
const input = 'bg-stone-50 border border-stone-200 rounded-xl px-3 py-2 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-green-500';
const EMPTY = { title: '', category: 'minutes', year: new Date().getFullYear(), visibility: 'members', file_url: '', description: '' };

/** scope="admin": CRUD všech dokumentů; scope="member": jen čtení členského archivu. */
export default function ArchiveDocsTab({ lang, readOnly, scope = 'admin' }: { lang: string; readOnly?: boolean; scope?: 'admin' | 'member' }) {
  const en = lang === 'en';
  const tx = (cs: string, e: string) => (en ? e : cs);
  const lbl = (m: Record<string, { cs: string; en: string }>, k: string) => (m[k] ? (en ? m[k].en : m[k].cs) : k);
  const { showToast } = useToast();
  const qc = useQueryClient();
  const [year, setYear] = useState('');
  const [cat, setCat] = useState('');
  const [form, setForm] = useState<Record<string, any>>(EMPTY);
  const [editId, setEditId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const url = scope === 'admin' ? '/api/admin/archive-docs' : '/api/member/archive-docs';
  const q = useQuery({ queryKey: ['archive_docs', scope], queryFn: () => authJson<{ documents: Doc[] }>(url) });
  const all = q.data?.documents || [];
  const years = Array.from(new Set(all.map((d) => d.year))).sort((a, b) => b - a);
  const docs = all.filter((d) => (!year || String(d.year) === year) && (!cat || d.category === cat));

  const call = async (payload: Record<string, unknown>) => {
    setBusy(true);
    try {
      await authJson('/api/admin/archive-docs', { method: 'POST', json: payload });
      await qc.invalidateQueries({ queryKey: ['archive_docs', scope] });
      return true;
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Error', 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {scope === 'admin' ? <AdminModuleHeader title={tx('Archiv dokumentů', 'Document archive')} description={tx('Zápisy, směrnice, výroční zprávy a smlouvy podle viditelnosti.', 'Minutes, bylaws, annual reports and contracts by visibility.')} /> : <h2 className="text-2xl font-black">{tx('Archiv dokumentů', 'Document archive')}</h2>}
      <div className="flex flex-wrap gap-2">
        <select className={input} value={year} onChange={(e) => setYear(e.target.value)}><option value="">{tx('Všechny roky', 'All years')}</option>{years.map((y) => <option key={y} value={y}>{y}</option>)}</select>
        <select className={input} value={cat} onChange={(e) => setCat(e.target.value)}><option value="">{tx('Všechny kategorie', 'All categories')}</option>{ARCHIVE_CATEGORIES.map((c) => <option key={c} value={c}>{lbl(ARCHIVE_CATEGORY_LABELS, c)}</option>)}</select>
      </div>
      {q.isLoading ? <Loader2 className="animate-spin text-stone-300" /> : null}
      <div className="space-y-2">
        {docs.map((d) => (
          <div key={d.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-stone-200 bg-white p-3 text-sm">
            <div className="min-w-0 flex-1">
              <a href={d.file_url} target="_blank" rel="noopener noreferrer" className="font-bold hover:underline inline-flex items-center gap-1">{d.title}<ExternalLink size={12} /></a>
              <div className="text-xs text-stone-500">{d.year} · {lbl(ARCHIVE_CATEGORY_LABELS, d.category)}{scope === 'admin' || d.visibility === 'board' ? ` · ${lbl(ARCHIVE_VISIBILITY_LABELS, d.visibility)}` : ''}{d.description ? ` · ${d.description}` : ''}</div>
            </div>
            {scope === 'admin' && !readOnly ? (<>
              <button className={btn} onClick={() => { setEditId(d.id); setForm({ ...d, description: d.description || '' }); }}>{tx('Upravit', 'Edit')}</button>
              <button className={btn} disabled={busy} onClick={() => { if (confirm(tx('Smazat dokument?', 'Delete document?'))) void call({ action: 'delete', id: d.id }); }}>×</button>
            </>) : null}
          </div>
        ))}
        {!docs.length && !q.isLoading ? <p className="text-sm text-stone-400">{tx('Žádné dokumenty.', 'No documents.')}</p> : null}
      </div>
      {scope === 'admin' && !readOnly ? (
        <div className="grid gap-2 md:grid-cols-3">
          <input className={input} placeholder={tx('Název', 'Title')} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <select className={input} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{ARCHIVE_CATEGORIES.map((c) => <option key={c} value={c}>{lbl(ARCHIVE_CATEGORY_LABELS, c)}</option>)}</select>
          <input type="number" className={input} value={form.year} onChange={(e) => setForm({ ...form, year: e.target.value })} />
          <select className={input} value={form.visibility} onChange={(e) => setForm({ ...form, visibility: e.target.value })}>{ARCHIVE_VISIBILITIES.map((c) => <option key={c} value={c}>{lbl(ARCHIVE_VISIBILITY_LABELS, c)}</option>)}</select>
          <input className={`${input} md:col-span-2`} placeholder={tx('URL souboru (https://… nebo /cesta)', 'File URL')} value={form.file_url} onChange={(e) => setForm({ ...form, file_url: e.target.value })} />
          <input className={`${input} md:col-span-2`} placeholder={tx('Stručný popis', 'Description')} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <div className="flex gap-2">
            <button className={btn} disabled={busy} onClick={async () => { if (await call({ action: 'save', id: editId, ...form })) { setForm(EMPTY); setEditId(null); } }}>{editId ? tx('Uložit', 'Save') : tx('Přidat dokument', 'Add document')}</button>
            {editId ? <button className={btn} onClick={() => { setEditId(null); setForm(EMPTY); }}>{tx('Zrušit', 'Cancel')}</button> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
