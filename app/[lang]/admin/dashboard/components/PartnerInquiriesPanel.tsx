'use client';

import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Inbox, Mail } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authJson } from '@/lib/http/auth-fetch';

type Inquiry = { id: string; created_at: string; name: string; email: string; organization: string | null; phone: string | null; message: string; status: string; handled_by: string | null };
const STATUSES = ['new', 'in_progress', 'done', 'spam'] as const;

/** Poptávky spolupráce z veřejné stránky /partneri. */
export default function PartnerInquiriesPanel({ readOnly = false }: { readOnly?: boolean }) {
  const t = useDictionary().partnerInquiries;
  const { showToast } = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin_partner_inquiries'], queryFn: () => authJson<{ items: Inquiry[] }>('/api/admin/partner-inquiries') });
  const setStatus = async (id: string, status: string) => {
    try {
      await authJson('/api/admin/partner-inquiries', { method: 'PATCH', json: { id, status } });
      await qc.invalidateQueries({ queryKey: ['admin_partner_inquiries'] });
    } catch {
      showToast(t.error, 'error');
    }
  };
  const items = q.data?.items || [];
  const label = (s: string) => (t.statuses as Record<string, string>)[s] || s;

  return (
    <section className="bg-white dark:bg-stone-900 p-6 rounded-[2rem] border border-stone-100 dark:border-stone-800 shadow-sm space-y-4">
      <h3 className="flex items-center gap-2 text-lg font-black text-stone-900 dark:text-white">
        <Inbox size={18} className="text-green-600" /> {t.title}
        {items.filter((i) => i.status === 'new').length ? (
          <span className="rounded-full bg-green-600 text-white px-2 py-0.5 text-[10px] font-black">{items.filter((i) => i.status === 'new').length}</span>
        ) : null}
      </h3>
      {q.isLoading ? <p className="text-sm text-stone-400">…</p> : null}
      {!q.isLoading && !items.length ? <p className="text-sm text-stone-500 dark:text-stone-400">{t.empty}</p> : null}
      <ul className="space-y-3">
        {items.map((i) => (
          <li key={i.id} className="rounded-2xl border border-stone-200 dark:border-stone-800 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-black text-stone-900 dark:text-white">
                {i.organization ? `${i.organization} · ` : ''}{i.name}
              </div>
              <div className="text-xs text-stone-500 dark:text-stone-400">{new Date(i.created_at).toLocaleString('cs-CZ')}</div>
            </div>
            <a href={`mailto:${i.email}`} className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-green-700 dark:text-green-400"><Mail size={12} /> {i.email}</a>
            {i.phone ? <span className="ml-3 text-xs text-stone-600 dark:text-stone-300">{i.phone}</span> : null}
            <p className="mt-2 whitespace-pre-wrap text-sm text-stone-700 dark:text-stone-200">{i.message}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {STATUSES.map((s) => (
                <button
                  key={s}
                  type="button"
                  disabled={readOnly || i.status === s}
                  onClick={() => void setStatus(i.id, s)}
                  className={`rounded-xl px-3 py-1.5 text-[10px] font-black uppercase tracking-widest border transition disabled:cursor-default ${i.status === s ? 'bg-green-600 border-green-600 text-white' : 'border-stone-300 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800 disabled:opacity-50'}`}
                >
                  {label(s)}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
