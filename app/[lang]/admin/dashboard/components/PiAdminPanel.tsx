'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Loader2, RefreshCcw, Sparkles, XCircle } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authJson } from '@/lib/http/auth-fetch';

type Status = {
  visibility: string;
  total: number;
  bySource: Record<string, number>;
  lastIndexedAt: string | null;
  llm: { configured: boolean; model: string | null; host: string | null; hasApiKey: boolean };
};

/** Stav Pupen Inteligence: velikost znalostní báze, konfigurace LLM a přeindexování. */
export default function PiAdminPanel({ readOnly = false }: { readOnly?: boolean }) {
  const t = useDictionary().pi;
  const { showToast } = useToast();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const q = useQuery({ queryKey: ['admin_pi_status'], queryFn: () => authJson<Status>('/api/admin/pi/status') });
  const d = q.data;
  const sources = t.sources as Record<string, string>;

  const reindex = async () => {
    setBusy(true);
    try {
      const r = await authJson<{ total: number }>('/api/admin/pi/reindex', { method: 'POST' });
      showToast(`${t.reindexDone}: ${r.total}`, 'success');
      await qc.invalidateQueries({ queryKey: ['admin_pi_status'] });
    } catch {
      showToast(t.reindexFailed, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-[2rem] p-6 shadow-sm space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-lg font-black text-stone-900 dark:text-white flex items-center gap-2"><Sparkles size={20} className="text-emerald-600" /> {t.adminTitle}</h3>
        {!readOnly ? (
          <button type="button" disabled={busy} onClick={() => void reindex()} className="inline-flex items-center gap-2 rounded-xl bg-green-600 text-white px-4 py-2 text-[10px] font-black uppercase tracking-widest disabled:opacity-50">
            {busy ? <Loader2 size={14} className="animate-spin" /> : <RefreshCcw size={14} />} {t.reindex}
          </button>
        ) : null}
      </div>
      <p className="text-sm text-stone-600 dark:text-stone-300">{t.adminDesc}</p>
      {q.isLoading ? <div className="text-sm text-stone-400">…</div> : null}
      {q.isError ? <div className="text-sm font-bold text-red-600">{t.statusFailed}</div> : null}
      {d ? (
        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded-2xl border border-stone-200 dark:border-stone-800 p-4">
            <div className="font-black text-stone-900 dark:text-white">{t.kbTitle}: {d.total}</div>
            <ul className="mt-2 text-xs text-stone-600 dark:text-stone-300 space-y-0.5">
              {Object.entries(d.bySource).map(([k, v]) => <li key={k}>{sources[k] || k}: <b>{v}</b></li>)}
            </ul>
            <div className="mt-2 text-xs text-stone-500 dark:text-stone-400">{t.lastIndexed}: {d.lastIndexedAt ? new Date(d.lastIndexedAt).toLocaleString('cs-CZ') : '—'}</div>
            <div className="mt-1 text-xs text-stone-500 dark:text-stone-400">{t.moduleState}: <b>{d.visibility}</b></div>
          </div>
          <div className="rounded-2xl border border-stone-200 dark:border-stone-800 p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="font-black text-stone-900 dark:text-white">{t.llmTitle}</div>
              {d.llm.configured ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 px-3 py-1 text-xs font-black"><CheckCircle2 size={14} /> {t.llmOn}</span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 px-3 py-1 text-xs font-black"><XCircle size={14} /> {t.llmOff}</span>
              )}
            </div>
            {d.llm.configured ? (
              <ul className="mt-2 text-xs font-mono text-stone-700 dark:text-stone-200 space-y-0.5">
                <li>PI_LLM_MODEL: {d.llm.model}</li>
                <li>PI_LLM_BASE_URL: {d.llm.host}</li>
                <li>PI_LLM_API_KEY: {d.llm.hasApiKey ? '✓' : '—'}</li>
              </ul>
            ) : null}
            <p className="mt-2 text-xs text-stone-500 dark:text-stone-400">{t.llmHint}</p>
          </div>
        </div>
      ) : null}
    </section>
  );
}
