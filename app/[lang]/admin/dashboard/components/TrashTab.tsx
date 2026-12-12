'use client';

import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RotateCcw, Trash2 } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authJson } from '@/lib/http/auth-fetch';
import AdminModuleHeader from './ui/AdminModuleHeader';
import AdminPanel from './ui/AdminPanel';

type Item = { entity: 'events' | 'posts' | 'profiles'; id: string; label: string; deleted_at: string; deleted_by: string | null; purge_at: string };

/** Koš: obnovení smazaných akcí, článků a členů; trvalé smazání jen superadmin. */
export default function TrashTab({ lang, canEdit, isSuperadmin }: { lang: string; canEdit: boolean; isSuperadmin: boolean }) {
  const t = (useDictionary() as unknown as { trash: Record<string, string> }).trash;
  const { showToast } = useToast();
  const qc = useQueryClient();
  const [filter, setFilter] = useState<'all' | Item['entity']>('all');
  const [busy, setBusy] = useState(false);
  const q = useQuery({ queryKey: ['admin_trash'], queryFn: () => authJson<{ items: Item[]; retentionDays: number }>('/api/admin/trash') });
  const items = useMemo(() => (q.data?.items || []).filter((i) => filter === 'all' || i.entity === filter), [q.data, filter]);
  const locale = lang === 'en' ? 'en-GB' : 'cs-CZ';

  const act = async (action: 'restore' | 'purge', it: Item) => {
    if (action === 'purge' && !confirm(t.confirmPurge)) return;
    setBusy(true);
    try {
      await authJson('/api/admin/trash', { method: 'POST', json: { action, entity: it.entity, ids: [it.id] } });
      await qc.invalidateQueries({ queryKey: ['admin_trash'] });
      await qc.invalidateQueries({ queryKey: [it.entity === 'posts' ? 'posts' : it.entity] });
      showToast(action === 'restore' ? t.restored : t.purged, 'success');
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Error', 'error');
    } finally {
      setBusy(false);
    }
  };

  const btn = 'inline-flex items-center gap-1.5 rounded-xl border border-stone-200 px-3 py-2 text-[10px] font-black uppercase tracking-widest disabled:opacity-50';
  return (
    <div className="space-y-6">
      <AdminModuleHeader title={t.title} description={(t.description || '').replace('{days}', String(q.data?.retentionDays ?? 30))} />
      <div className="flex flex-wrap gap-2">
        {(['all', 'events', 'posts', 'profiles'] as const).map((f) => (
          <button key={f} type="button" className={`${btn} ${filter === f ? 'bg-stone-900 text-white' : 'bg-white'}`} onClick={() => setFilter(f)}>{t[`filter_${f}`]}</button>
        ))}
      </div>
      <AdminPanel className="divide-y divide-stone-100 p-2">
        {items.map((it) => (
          <div key={`${it.entity}:${it.id}`} className="flex flex-wrap items-center gap-3 p-3 text-sm">
            <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[9px] font-black uppercase tracking-widest">{t[`entity_${it.entity}`]}</span>
            <div className="min-w-0 flex-1">
              <div className="font-bold">{it.label}</div>
              <div className="text-xs text-stone-500">{t.deletedAt}: {new Date(it.deleted_at).toLocaleString(locale)}{it.deleted_by ? ` · ${it.deleted_by}` : ''} · {t.purgeAt}: {new Date(it.purge_at).toLocaleDateString(locale)}</div>
            </div>
            {canEdit ? <button type="button" className={btn} disabled={busy} onClick={() => void act('restore', it)}><RotateCcw size={12} /> {t.restore}</button> : null}
            {isSuperadmin ? <button type="button" className={`${btn} border-red-200 text-red-700`} disabled={busy} onClick={() => void act('purge', it)}><Trash2 size={12} /> {t.purge}</button> : null}
          </div>
        ))}
        {!items.length && !q.isLoading ? <p className="p-6 text-center text-sm text-stone-400">{t.empty}</p> : null}
      </AdminPanel>
    </div>
  );
}
