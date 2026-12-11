'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Plus } from 'lucide-react';
import { useToast } from '@/app/context/ToastContext';
import { authJson } from '@/lib/http/auth-fetch';
import AdminModuleHeader from './ui/AdminModuleHeader';
import AdminPanel from './ui/AdminPanel';

type Article = { id: string; category: string; title: string; content: string; visibility: 'members' | 'board'; is_published: boolean; updated_at: string };

const input = 'w-full bg-stone-50 border border-stone-200 rounded-xl px-3 py-2 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-green-500';
const btn = 'inline-flex items-center gap-1 rounded-xl px-3 py-2 text-[10px] font-black uppercase tracking-widest border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-50';
const primary = 'inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-[10px] font-black uppercase tracking-widest bg-green-600 text-white hover:bg-green-700 disabled:opacity-50';
const NEW: Omit<Article, 'id' | 'updated_at'> & { id?: string } = { category: 'Obecné', title: '', content: '', visibility: 'members', is_published: true };

export default function WikiTab({ lang, readOnly }: { lang: string; readOnly?: boolean }) {
  const en = lang === 'en';
  const tx = (cs: string, e: string) => (en ? e : cs);
  const { showToast } = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin_wiki'], queryFn: () => authJson<{ articles: Article[] }>('/api/admin/wiki') });
  const [draft, setDraft] = useState<typeof NEW | null>(null);
  const [busy, setBusy] = useState(false);

  const call = async (payload: Record<string, unknown>) => {
    setBusy(true);
    try {
      await authJson('/api/admin/wiki', { method: 'POST', json: payload });
      await qc.invalidateQueries({ queryKey: ['admin_wiki'] });
      showToast(tx('Uloženo.', 'Saved.'), 'success');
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
      <AdminModuleHeader title="Pupen Wiki" description={tx('Interní znalostní báze pro členy a výbor.', 'Internal knowledge base for members and the board.')}
        actions={!readOnly ? <button className={primary} onClick={() => setDraft({ ...NEW })}><Plus size={14} /> {tx('Nový článek', 'New article')}</button> : null} />
      {draft ? (
        <AdminPanel className="p-6 space-y-3">
          <div className="grid gap-3 md:grid-cols-[2fr_1fr_1fr]">
            <input className={input} placeholder={tx('Název', 'Title')} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
            <input className={input} placeholder={tx('Kategorie', 'Category')} value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })} />
            <select className={input} value={draft.visibility} onChange={(e) => setDraft({ ...draft, visibility: e.target.value as 'members' | 'board' })}>
              <option value="members">{tx('Všichni členové', 'All members')}</option>
              <option value="board">{tx('Jen výbor', 'Board only')}</option>
            </select>
          </div>
          <textarea className={`${input} min-h-64 font-mono`} placeholder={tx('Obsah (text nebo základní HTML)', 'Content (text or basic HTML)')} value={draft.content} onChange={(e) => setDraft({ ...draft, content: e.target.value })} />
          <label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" checked={draft.is_published} onChange={(e) => setDraft({ ...draft, is_published: e.target.checked })} /> {tx('Publikováno', 'Published')}</label>
          <div className="flex gap-2 justify-end">
            <button className={btn} onClick={() => setDraft(null)}>{tx('Zrušit', 'Cancel')}</button>
            <button className={primary} disabled={busy || !draft.title.trim()} onClick={async () => { if (await call({ action: 'save', ...draft })) setDraft(null); }}>{tx('Uložit', 'Save')}</button>
          </div>
        </AdminPanel>
      ) : null}
      <AdminPanel className="p-6">
        {q.isLoading ? <Loader2 className="animate-spin text-stone-300" /> : (
          <ul className="divide-y divide-stone-100 text-sm">
            {(q.data?.articles || []).map((a) => (
              <li key={a.id} className="py-2 flex items-center justify-between gap-2">
                <span className={a.is_published ? '' : 'opacity-50'}><span className="text-[10px] font-black uppercase tracking-widest text-stone-400">{a.category}</span> · <b>{a.title}</b>{a.visibility === 'board' ? ` · ${tx('výbor', 'board')}` : ''}</span>
                {!readOnly ? (
                  <span className="flex gap-2">
                    <button className={btn} onClick={() => setDraft({ ...a })}>{tx('Upravit', 'Edit')}</button>
                    <button className={btn} disabled={busy} onClick={() => call({ action: 'delete', id: a.id })}>{tx('Smazat', 'Delete')}</button>
                  </span>
                ) : null}
              </li>
            ))}
            {!q.data?.articles?.length ? <li className="py-2 text-stone-500">{tx('Zatím žádné články.', 'No articles yet.')}</li> : null}
          </ul>
        )}
      </AdminPanel>
    </div>
  );
}
