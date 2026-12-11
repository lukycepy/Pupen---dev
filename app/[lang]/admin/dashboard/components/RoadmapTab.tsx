'use client';

import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, CheckCircle2, ExternalLink, Eye, EyeOff, Loader2, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import ConfirmModal from '@/app/components/ConfirmModal';
import Dialog from '@/app/components/ui/Dialog';
import { authJson } from '@/lib/http/auth-fetch';
import AdminModuleHeader from './ui/AdminModuleHeader';
import AdminPanel from './ui/AdminPanel';

type Status = 'planned' | 'in_progress' | 'testing' | 'done';
type Category = { id: string; slug: string; title_cs: string; title_en: string; description_cs: string; description_en: string; changelog_area: string; sort_order: number; is_active: boolean };
type Item = { id: string; category_id: string; title_cs: string; title_en: string; description_cs: string; description_en: string; status: Status; progress: number; sort_order: number; is_public: boolean; auto_sync?: boolean; changelog_entry_id: string | null; completed_at: string | null };
type Entry = { id: string; entry_date: string; version: string | null; type: string; area: string; access: string; text_cs: string; text_en: string; href: string | null; is_published: boolean; roadmap_item_id: string | null };
type Data = { categories: Category[]; items: Item[]; entries: Entry[] };

const STATUSES: Status[] = ['planned', 'in_progress', 'testing', 'done'];
const TYPES = ['added', 'changed', 'fixed', 'removed'];
const AREAS = ['web', 'events', 'tickets', 'membership', 'finance', 'newsletter', 'trustbox', 'email', 'security', 'admin', 'system'];
const ACCESS = ['public', 'member', 'admin'];
const STATUS_CLS: Record<Status, string> = {
  planned: 'bg-stone-100 text-stone-700',
  in_progress: 'bg-amber-100 text-amber-800',
  testing: 'bg-sky-100 text-sky-800',
  done: 'bg-green-100 text-green-800',
};

const input = 'w-full bg-stone-50 border border-stone-200 rounded-xl px-3 py-2 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-green-500';
const lbl = 'block text-[10px] font-black uppercase tracking-widest text-stone-400 mb-1';
const btn = 'inline-flex items-center gap-1 rounded-xl px-3 py-2 text-[10px] font-black uppercase tracking-widest border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-50';
const primary = 'inline-flex items-center gap-2 rounded-xl px-4 py-3 text-[10px] font-black uppercase tracking-widest bg-green-600 text-white hover:bg-green-700 disabled:opacity-50';
const dialogPanel = 'w-full max-w-2xl rounded-t-[2rem] border-2 border-black bg-white sm:rounded-[2.5rem] dark:border-white dark:bg-black max-h-[92dvh] overflow-y-auto';

type CompleteDraft = { item: Item; text_cs: string; text_en: string; type: string; area: string; access: string; href: string; version: string };

export default function RoadmapTab({ lang, readOnly }: { lang: string; readOnly?: boolean }) {
  const t = useDictionary().adminRoadmap as Record<string, string>;
  const { showToast } = useToast();
  const qc = useQueryClient();
  const [showDone, setShowDone] = useState(false);
  const [visFilter, setVisFilter] = useState<'all' | 'public' | 'queue'>('all');
  const [catDraft, setCatDraft] = useState<Partial<Category> | null>(null);
  const [itemDraft, setItemDraft] = useState<Partial<Item> | null>(null);
  const [entryDraft, setEntryDraft] = useState<Partial<Entry> | null>(null);
  const [complete, setComplete] = useState<CompleteDraft | null>(null);
  const [confirm, setConfirm] = useState<{ title: string; message: string; run: () => Promise<void> } | null>(null);
  const [busy, setBusy] = useState(false);

  const q = useQuery({ queryKey: ['admin_roadmap'], queryFn: () => authJson<Data>('/api/admin/roadmap') });
  const data = q.data;
  const err = (e: unknown) => {
    const code = e instanceof Error ? e.message : String(e);
    return t[`err_${code}`] || code;
  };

  const call = async (payload: Record<string, unknown>, okMsg?: string) => {
    setBusy(true);
    try {
      const res = await authJson('/api/admin/roadmap', { method: 'POST', json: payload });
      if (okMsg) showToast(okMsg, 'success');
      await qc.invalidateQueries({ queryKey: ['admin_roadmap'] });
      return res;
    } catch (e) {
      showToast(err(e), 'error');
      throw e;
    } finally {
      setBusy(false);
    }
  };

  const itemsBy = useMemo(() => {
    const map = new Map<string, Item[]>();
    for (const i of data?.items || []) {
      if (!showDone && i.status === 'done') continue;
      if (visFilter === 'public' && !i.is_public) continue;
      if (visFilter === 'queue' && i.is_public) continue;
      map.set(i.category_id, [...(map.get(i.category_id) || []), i]);
    }
    return map;
  }, [data?.items, showDone, visFilter]);

  const stats = useMemo(() => {
    const items = data?.items || [];
    const active = items.filter((i) => i.status !== 'done');
    return {
      planned: active.filter((i) => i.status === 'planned').length,
      inProgress: active.filter((i) => i.status === 'in_progress').length,
      testing: active.filter((i) => i.status === 'testing').length,
      done: items.length - active.length,
      overall: active.length ? Math.round(active.reduce((a, i) => a + i.progress, 0) / active.length) : 0,
    };
  }, [data?.items]);

  const move = (catId: string, id: string, dir: -1 | 1) => {
    const list = (data?.items || []).filter((i) => i.category_id === catId).sort((a, b) => a.sort_order - b.sort_order);
    const idx = list.findIndex((i) => i.id === id);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= list.length) return;
    const ids = list.map((i) => i.id);
    [ids[idx], ids[target]] = [ids[target], ids[idx]];
    call({ action: 'item_reorder', ids }).catch(() => {});
  };

  const openComplete = (item: Item) => {
    const cat = data?.categories.find((c) => c.id === item.category_id);
    setComplete({
      item,
      text_cs: item.description_cs ? `${item.title_cs}: ${item.description_cs}` : item.title_cs,
      text_en: item.title_en ? (item.description_en ? `${item.title_en}: ${item.description_en}` : item.title_en) : '',
      type: 'added',
      area: cat?.changelog_area || 'web',
      access: 'public',
      href: '',
      version: '',
    });
  };

  const saveItem = async () => {
    if (!itemDraft) return;
    const { id, ...rest } = itemDraft;
    // Přepnutí na „done“ přes formulář → stejný tok jako tlačítko Dokončit (vlastní text do changelogu).
    if (id && rest.status === 'done') {
      const original = data?.items.find((i) => i.id === id);
      if (original && original.status !== 'done') {
        await call({ action: 'item_update', id, ...rest, status: original.status }).catch(() => null);
        setItemDraft(null);
        openComplete({ ...original, ...rest, status: original.status } as Item);
        return;
      }
    }
    const fields = { category_id: rest.category_id, title_cs: rest.title_cs, title_en: rest.title_en, description_cs: rest.description_cs, description_en: rest.description_en, status: rest.status, progress: rest.progress, is_public: rest.is_public, auto_sync: rest.auto_sync !== false };
    await call(id ? { action: 'item_update', id, ...fields } : { action: 'item_create', ...fields }, t.saved).then(() => setItemDraft(null)).catch(() => {});
  };

  const saveCategory = async () => {
    if (!catDraft) return;
    const { id, ...rest } = catDraft;
    const fields = { slug: rest.slug, title_cs: rest.title_cs, title_en: rest.title_en, description_cs: rest.description_cs, description_en: rest.description_en, changelog_area: rest.changelog_area, sort_order: rest.sort_order, is_active: rest.is_active };
    await call(id ? { action: 'category_update', id, ...fields } : { action: 'category_create', ...fields }, t.saved).then(() => setCatDraft(null)).catch(() => {});
  };

  const saveEntry = async () => {
    if (!entryDraft) return;
    const { id, ...rest } = entryDraft;
    const fields = { text_cs: rest.text_cs, text_en: rest.text_en, type: rest.type, area: rest.area, access: rest.access, href: rest.href || '', version: rest.version || '', entry_date: rest.entry_date, is_published: rest.is_published !== false };
    await call(id ? { action: 'entry_update', id, ...fields } : { action: 'entry_create', ...fields }, t.saved).then(() => setEntryDraft(null)).catch(() => {});
  };

  const runComplete = async () => {
    if (!complete) return;
    const { item, ...rest } = complete;
    await call({ action: 'item_complete', id: item.id, ...rest }, t.completedMsg).then(() => setComplete(null)).catch(() => {});
  };

  const statusLabel = (s: string) => t[`status_${s}`] || s;
  const catTitle = (c: Category) => (lang === 'en' && c.title_en ? c.title_en : c.title_cs);

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <ConfirmModal
        isOpen={!!confirm}
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          const c = confirm;
          setConfirm(null);
          c?.run().catch(() => {});
        }}
        title={confirm?.title || ''}
        message={confirm?.message || ''}
        confirmLabel={t.delete}
        cancelLabel={t.cancel}
      />

      <AdminModuleHeader
        title={t.title}
        description={t.description}
        actions={
          <div className="flex flex-wrap gap-2">
            <a href={`/${lang}/roadmap`} target="_blank" rel="noreferrer" className={btn}><ExternalLink size={12} />{t.openPublic}</a>
            <a href={`/${lang}/changelog`} target="_blank" rel="noreferrer" className={btn}><ExternalLink size={12} />{t.openChangelog}</a>
            {!readOnly ? (
              <>
                <button type="button" className={btn} onClick={() => setCatDraft({ title_cs: '', title_en: '', description_cs: '', description_en: '', changelog_area: 'web', sort_order: ((data?.categories.length || 0) + 1) * 10, is_active: true })}>
                  <Plus size={12} />{t.newCategory}
                </button>
                <button type="button" className={primary} disabled={!data?.categories.length} onClick={() => setItemDraft({ category_id: data?.categories[0]?.id, title_cs: '', title_en: '', description_cs: '', description_en: '', status: 'planned', progress: 0, is_public: true })}>
                  <Plus size={14} />{t.newItem}
                </button>
              </>
            ) : null}
          </div>
        }
      />

      {q.isLoading ? (
        <div className="py-16 flex justify-center"><Loader2 className="animate-spin text-stone-300" /></div>
      ) : q.error ? (
        <AdminPanel className="p-6 text-sm font-bold text-red-600">{err(q.error)}</AdminPanel>
      ) : data ? (
        <>
          <AdminPanel className="p-5">
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
              {[
                [t.status_planned, stats.planned],
                [t.status_in_progress, stats.inProgress],
                [t.status_testing, stats.testing],
                [t.statDone, stats.done],
                [t.statOverall, `${stats.overall} %`],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-2xl bg-stone-50 p-3">
                  <div className="text-[10px] font-black uppercase tracking-widest text-stone-400">{label}</div>
                  <div className="text-2xl font-black text-stone-900">{value}</div>
                </div>
              ))}
            </div>
            <label className="mt-4 inline-flex items-center gap-2 text-xs font-bold text-stone-600">
              <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} />
              {t.showDone}
            </label>
            <div className="mt-3 flex flex-wrap items-center gap-1" role="group" aria-label={t.visibility}>
              {([['all', t.filterAll], ['public', t.filterPublic], ['queue', t.filterQueue]] as const).map(([k, label]) => (
                <button key={k} type="button" aria-pressed={visFilter === k} onClick={() => setVisFilter(k)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-black ${visFilter === k ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-600'}`}>
                  {label} ({k === 'all' ? data.items.filter((i) => i.status !== 'done').length : data.items.filter((i) => i.status !== 'done' && i.is_public === (k === 'public')).length})
                </button>
              ))}
            </div>
          </AdminPanel>

          {data.categories.map((c) => {
            const items = (itemsBy.get(c.id) || []).sort((a, b) => a.sort_order - b.sort_order);
            return (
              <AdminPanel key={c.id} className="p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-lg font-black text-stone-900 dark:text-white">
                      {catTitle(c)} {!c.is_active ? <span className="ml-2 rounded-lg bg-stone-200 px-2 py-0.5 text-[10px] uppercase">{t.inactive}</span> : null}
                    </div>
                    <div className="text-xs font-bold text-stone-400">/{c.slug} · {t.area}: {c.changelog_area} · {items.length} {t.itemsCount}</div>
                  </div>
                  {!readOnly ? (
                    <div className="flex gap-1">
                      <button type="button" className={btn} onClick={() => setItemDraft({ category_id: c.id, title_cs: '', title_en: '', description_cs: '', description_en: '', status: 'planned', progress: 0, is_public: true })}><Plus size={12} />{t.addItem}</button>
                      <button type="button" className={btn} onClick={() => setCatDraft(c)}><Pencil size={12} />{t.edit}</button>
                      <button type="button" className={`${btn} !text-red-600`} onClick={() => setConfirm({ title: catTitle(c), message: t.deleteCategoryConfirm, run: () => call({ action: 'category_delete', id: c.id }, t.deleted) })}><Trash2 size={12} /></button>
                    </div>
                  ) : null}
                </div>

                {items.length === 0 ? (
                  <div className="text-xs font-bold uppercase text-stone-400">{t.noItems}</div>
                ) : (
                  <ul className="space-y-2">
                    {items.map((i, idx) => (
                      <li key={i.id} className="rounded-2xl border border-stone-100 bg-stone-50 p-3 dark:bg-stone-950 dark:border-stone-800">
                        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className={`rounded-lg px-2 py-0.5 text-[10px] font-black uppercase ${STATUS_CLS[i.status]}`}>{statusLabel(i.status)}</span>
                              <span className="font-black text-stone-900 dark:text-white">{i.title_cs}</span>
                              {i.is_public
                                ? <span className="inline-flex items-center gap-1 rounded-lg bg-green-100 px-2 py-0.5 text-[10px] font-black uppercase text-green-800"><Eye size={10} />{t.badgePublic}</span>
                                : <span className="inline-flex items-center gap-1 rounded-lg bg-violet-100 px-2 py-0.5 text-[10px] font-black uppercase text-violet-800"><EyeOff size={10} />{t.badgeQueue}</span>}
                            </div>
                            {i.description_cs ? <div className="mt-1 text-xs font-medium text-stone-500">{i.description_cs}</div> : null}
                            {i.status === 'done' && i.completed_at ? <div className="mt-1 text-[10px] font-bold text-green-700">{t.completedAt}: {new Date(i.completed_at).toLocaleDateString(lang === 'en' ? 'en-GB' : 'cs-CZ')}</div> : null}
                          </div>
                          {!readOnly ? (
                            <div className="flex flex-wrap items-center gap-2">
                              {i.status !== 'done' ? (
                                <>
                                  <select aria-label={t.status} value={i.status} disabled={busy} className="rounded-xl border border-stone-200 bg-white px-2 py-1.5 text-xs font-bold"
                                    onChange={(e) => (e.target.value === 'done' ? openComplete(i) : call({ action: 'item_update', id: i.id, status: e.target.value }).catch(() => {}))}>
                                    {STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
                                  </select>
                                  <ProgressInput value={i.progress} label={t.progress} disabled={busy} onCommit={(v) => call({ action: 'item_update', id: i.id, progress: v }).catch(() => {})} />
                                  <button type="button" className={btn} disabled={busy || idx === 0} onClick={() => move(c.id, i.id, -1)} aria-label={t.moveUp}><ArrowUp size={12} /></button>
                                  <button type="button" className={btn} disabled={busy || idx === items.length - 1} onClick={() => move(c.id, i.id, 1)} aria-label={t.moveDown}><ArrowDown size={12} /></button>
                                  <button type="button" className={`${btn} !bg-green-600 !text-white !border-green-600`} onClick={() => openComplete(i)}><CheckCircle2 size={12} />{t.complete}</button>
                                </>
                              ) : (
                                <button type="button" className={btn} onClick={() => call({ action: 'item_update', id: i.id, status: 'testing' }, t.reopened).catch(() => {})}>{t.reopen}</button>
                              )}
                              <button type="button" className={btn} onClick={() => setItemDraft(i)} aria-label={t.edit}><Pencil size={12} /></button>
                              <button type="button" className={`${btn} !text-red-600`} onClick={() => setConfirm({ title: i.title_cs, message: t.deleteItemConfirm, run: () => call({ action: 'item_delete', id: i.id }, t.deleted) })} aria-label={t.delete}><Trash2 size={12} /></button>
                            </div>
                          ) : (
                            <div className="text-xs font-black text-stone-500">{i.progress} %</div>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </AdminPanel>
            );
          })}

          <AdminPanel className="p-5 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="text-lg font-black text-stone-900 dark:text-white">{t.entriesTitle}</div>
                <div className="text-xs font-medium text-stone-500">{t.entriesHint}</div>
              </div>
              {!readOnly ? (
                <button type="button" className={btn} onClick={() => setEntryDraft({ text_cs: '', text_en: '', type: 'added', area: 'web', access: 'public', href: '', version: '', entry_date: new Date().toISOString().slice(0, 10), is_published: true })}>
                  <Plus size={12} />{t.newEntry}
                </button>
              ) : null}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[10px] uppercase tracking-widest text-stone-400"><th className="py-2">{t.date}</th><th>{t.text}</th><th>{t.type}</th><th>{t.area}</th><th /></tr>
                </thead>
                <tbody>
                  {data.entries.map((e) => (
                    <tr key={e.id} className={`border-t border-stone-100 align-top ${e.is_published ? '' : 'opacity-50'}`}>
                      <td className="py-2 pr-3 whitespace-nowrap text-xs font-bold">{e.entry_date}{e.version ? <div className="font-mono text-stone-400">{e.version}</div> : null}</td>
                      <td className="py-2 pr-3">{e.text_cs}{e.roadmap_item_id ? <div className="text-[10px] font-black uppercase text-green-700">{t.fromRoadmap}</div> : null}</td>
                      <td className="py-2 pr-3 text-xs">{t[`type_${e.type}`] || e.type}</td>
                      <td className="py-2 pr-3 text-xs">{e.area}</td>
                      <td className="py-2">
                        {!readOnly ? (
                          <div className="flex gap-1">
                            <button type="button" className={btn} title={e.is_published ? t.unpublish : t.publish}
                              onClick={() => call({ action: 'entry_update', id: e.id, text_cs: e.text_cs, text_en: e.text_en, type: e.type, area: e.area, access: e.access, href: e.href || '', version: e.version || '', entry_date: e.entry_date, is_published: !e.is_published }, e.is_published ? t.unpublished : t.publishedMsg).catch(() => {})}>
                              {e.is_published ? <EyeOff size={12} /> : <Eye size={12} />}
                            </button>
                            <button type="button" className={btn} onClick={() => setEntryDraft(e)} aria-label={t.edit}><Pencil size={12} /></button>
                            <button type="button" className={`${btn} !text-red-600`} onClick={() => setConfirm({ title: e.text_cs.slice(0, 80), message: t.deleteEntryConfirm, run: () => call({ action: 'entry_delete', id: e.id }, t.deleted) })} aria-label={t.delete}><Trash2 size={12} /></button>
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                  {!data.entries.length ? <tr><td colSpan={5} className="py-4 text-center text-xs font-bold uppercase text-stone-400">{t.noEntries}</td></tr> : null}
                </tbody>
              </table>
            </div>
          </AdminPanel>
        </>
      ) : null}

      {/* Kategorie */}
      <Dialog open={!!catDraft} onClose={() => setCatDraft(null)} panelClassName={dialogPanel} ariaLabel={t.category}>
        {catDraft ? (
          <FormShell title={catDraft.id ? t.editCategory : t.newCategory} onClose={() => setCatDraft(null)} closeLabel={t.cancel}>
            <div className="grid md:grid-cols-2 gap-3">
              <Field label={t.titleCs}><input className={input} value={catDraft.title_cs || ''} onChange={(e) => setCatDraft({ ...catDraft, title_cs: e.target.value })} /></Field>
              <Field label={t.titleEn}><input className={input} value={catDraft.title_en || ''} onChange={(e) => setCatDraft({ ...catDraft, title_en: e.target.value })} /></Field>
              <Field label={t.descriptionCs}><textarea rows={2} className={input} value={catDraft.description_cs || ''} onChange={(e) => setCatDraft({ ...catDraft, description_cs: e.target.value })} /></Field>
              <Field label={t.descriptionEn}><textarea rows={2} className={input} value={catDraft.description_en || ''} onChange={(e) => setCatDraft({ ...catDraft, description_en: e.target.value })} /></Field>
              <Field label={t.slug}><input className={input} placeholder={t.slugAuto} value={catDraft.slug || ''} onChange={(e) => setCatDraft({ ...catDraft, slug: e.target.value })} /></Field>
              <Field label={t.area}>
                <select className={input} value={catDraft.changelog_area || 'web'} onChange={(e) => setCatDraft({ ...catDraft, changelog_area: e.target.value })}>
                  {AREAS.map((a) => <option key={a} value={a}>{a}</option>)}
                </select>
              </Field>
              <Field label={t.sortOrder}><input type="number" className={input} value={catDraft.sort_order ?? 0} onChange={(e) => setCatDraft({ ...catDraft, sort_order: Number(e.target.value) })} /></Field>
              <label className="flex items-center gap-2 pt-5 text-sm font-bold"><input type="checkbox" checked={catDraft.is_active !== false} onChange={(e) => setCatDraft({ ...catDraft, is_active: e.target.checked })} />{t.active}</label>
            </div>
            <button type="button" className={primary} disabled={busy || !catDraft.title_cs?.trim()} onClick={saveCategory}>{t.save}</button>
          </FormShell>
        ) : null}
      </Dialog>

      {/* Položka */}
      <Dialog open={!!itemDraft} onClose={() => setItemDraft(null)} panelClassName={dialogPanel} ariaLabel={t.item}>
        {itemDraft ? (
          <FormShell title={itemDraft.id ? t.editItem : t.newItem} onClose={() => setItemDraft(null)} closeLabel={t.cancel}>
            <div className="grid md:grid-cols-2 gap-3">
              <Field label={t.category}>
                <select className={input} value={itemDraft.category_id || ''} onChange={(e) => setItemDraft({ ...itemDraft, category_id: e.target.value })}>
                  {data?.categories.map((c) => <option key={c.id} value={c.id}>{c.title_cs}</option>)}
                </select>
              </Field>
              <Field label={t.status}>
                <select className={input} value={itemDraft.status || 'planned'} onChange={(e) => setItemDraft({ ...itemDraft, status: e.target.value as Status })}>
                  {STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
                </select>
              </Field>
              <Field label={t.titleCs}><input className={input} value={itemDraft.title_cs || ''} onChange={(e) => setItemDraft({ ...itemDraft, title_cs: e.target.value })} /></Field>
              <Field label={t.titleEn}><input className={input} value={itemDraft.title_en || ''} onChange={(e) => setItemDraft({ ...itemDraft, title_en: e.target.value })} /></Field>
              <Field label={t.descriptionCs}><textarea rows={3} className={input} value={itemDraft.description_cs || ''} onChange={(e) => setItemDraft({ ...itemDraft, description_cs: e.target.value })} /></Field>
              <Field label={t.descriptionEn}><textarea rows={3} className={input} value={itemDraft.description_en || ''} onChange={(e) => setItemDraft({ ...itemDraft, description_en: e.target.value })} /></Field>
              <Field label={`${t.progress}: ${itemDraft.progress ?? 0} %`}>
                <input type="range" min={0} max={100} step={5} className="w-full" value={itemDraft.progress ?? 0} onChange={(e) => setItemDraft({ ...itemDraft, progress: Number(e.target.value) })} />
              </Field>
              <label className="flex items-center gap-2 pt-5 text-sm font-bold"><input type="checkbox" checked={itemDraft.is_public !== false} onChange={(e) => setItemDraft({ ...itemDraft, is_public: e.target.checked })} />{t.public}</label>
              <label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" checked={itemDraft.auto_sync !== false} onChange={(e) => setItemDraft({ ...itemDraft, auto_sync: e.target.checked })} />{t.autoSync}</label>
            </div>
            {itemDraft.status === 'done' ? <p className="text-xs font-bold text-green-700">{t.doneViaComplete}</p> : null}
            <button type="button" className={primary} disabled={busy || !itemDraft.title_cs?.trim()} onClick={saveItem}>{t.save}</button>
          </FormShell>
        ) : null}
      </Dialog>

      {/* Dokončení → changelog */}
      <Dialog open={!!complete} onClose={() => setComplete(null)} panelClassName={dialogPanel} ariaLabel={t.completeTitle}>
        {complete ? (
          <FormShell title={t.completeTitle} onClose={() => setComplete(null)} closeLabel={t.cancel}>
            <p className="text-sm font-medium text-stone-600">{t.completeHint}</p>
            <div className="font-black text-stone-900">{complete.item.title_cs}</div>
            <EntryFields t={t} value={complete} onChange={(patch) => setComplete({ ...complete, ...patch })} />
            <button type="button" className={primary} disabled={busy || !complete.text_cs.trim()} onClick={runComplete}>
              <CheckCircle2 size={14} />{t.completeConfirm}
            </button>
          </FormShell>
        ) : null}
      </Dialog>

      {/* Ruční záznam changelogu */}
      <Dialog open={!!entryDraft} onClose={() => setEntryDraft(null)} panelClassName={dialogPanel} ariaLabel={t.entriesTitle}>
        {entryDraft ? (
          <FormShell title={entryDraft.id ? t.editEntry : t.newEntry} onClose={() => setEntryDraft(null)} closeLabel={t.cancel}>
            <EntryFields
              t={t}
              value={{ text_cs: entryDraft.text_cs || '', text_en: entryDraft.text_en || '', type: entryDraft.type || 'added', area: entryDraft.area || 'web', access: entryDraft.access || 'public', href: entryDraft.href || '', version: entryDraft.version || '' }}
              onChange={(patch) => setEntryDraft({ ...entryDraft, ...patch })}
            />
            <div className="grid md:grid-cols-2 gap-3">
              <Field label={t.date}><input type="date" className={input} value={entryDraft.entry_date || ''} onChange={(e) => setEntryDraft({ ...entryDraft, entry_date: e.target.value })} /></Field>
              <label className="flex items-center gap-2 pt-5 text-sm font-bold"><input type="checkbox" checked={entryDraft.is_published !== false} onChange={(e) => setEntryDraft({ ...entryDraft, is_published: e.target.checked })} />{t.published}</label>
            </div>
            <button type="button" className={primary} disabled={busy || !entryDraft.text_cs?.trim()} onClick={saveEntry}>{t.save}</button>
          </FormShell>
        ) : null}
      </Dialog>
    </div>
  );
}

function FormShell({ title, onClose, closeLabel, children }: { title: string; onClose: () => void; closeLabel: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="p-5 border-b border-stone-100 flex items-center justify-between">
        <div className="font-black text-stone-900 dark:text-white">{title}</div>
        <button type="button" onClick={onClose} className="p-2 rounded-xl hover:bg-stone-50 text-stone-400" aria-label={closeLabel}><X size={18} /></button>
      </div>
      <div className="p-6 space-y-4">{children}</div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className={lbl}>{label}</span>
      {children}
    </label>
  );
}

type EntryValue = { text_cs: string; text_en: string; type: string; area: string; access: string; href: string; version: string };

function EntryFields({ t, value, onChange }: { t: Record<string, string>; value: EntryValue; onChange: (patch: Partial<EntryValue>) => void }) {
  return (
    <div className="grid md:grid-cols-2 gap-3">
      <Field label={t.textCs}><textarea rows={3} className={input} maxLength={500} value={value.text_cs} onChange={(e) => onChange({ text_cs: e.target.value })} /></Field>
      <Field label={t.textEn}><textarea rows={3} className={input} maxLength={500} value={value.text_en} onChange={(e) => onChange({ text_en: e.target.value })} /></Field>
      <Field label={t.type}>
        <select className={input} value={value.type} onChange={(e) => onChange({ type: e.target.value })}>
          {TYPES.map((x) => <option key={x} value={x}>{t[`type_${x}`] || x}</option>)}
        </select>
      </Field>
      <Field label={t.area}>
        <select className={input} value={value.area} onChange={(e) => onChange({ area: e.target.value })}>
          {AREAS.map((x) => <option key={x} value={x}>{x}</option>)}
        </select>
      </Field>
      <Field label={t.access}>
        <select className={input} value={value.access} onChange={(e) => onChange({ access: e.target.value })}>
          {ACCESS.map((x) => <option key={x} value={x}>{t[`access_${x}`] || x}</option>)}
        </select>
      </Field>
      <Field label={t.href}><input className={input} placeholder="/clen" value={value.href} onChange={(e) => onChange({ href: e.target.value })} /></Field>
      <Field label={t.version}><input className={input} placeholder={t.versionAuto} value={value.version} onChange={(e) => onChange({ version: e.target.value })} /></Field>
    </div>
  );
}

function ProgressInput({ value, label, disabled, onCommit }: { value: number; label: string; disabled?: boolean; onCommit: (v: number) => void }) {
  const [v, setV] = useState(value);
  React.useEffect(() => setV(value), [value]);
  const commit = () => {
    const n = Math.max(0, Math.min(100, Math.round(v)));
    if (n !== value) onCommit(n);
  };
  return (
    <label className="inline-flex items-center gap-2 text-xs font-bold text-stone-500">
      <input
        type="range" min={0} max={100} step={5} value={v} disabled={disabled} aria-label={label}
        onChange={(e) => setV(Number(e.target.value))} onMouseUp={commit} onTouchEnd={commit} onKeyUp={commit} className="w-24"
      />
      <span className="w-10 text-right">{v} %</span>
    </label>
  );
}
