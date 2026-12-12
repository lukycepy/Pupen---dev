'use client';

import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Loader2, Plus, Save, Trash2, X } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authJson } from '@/lib/http/auth-fetch';
import { EDITORIAL_KINDS, EDITORIAL_STATUSES, PLATFORM_LIMITS, SOCIAL_PLATFORMS, type EditorialStatus, type PlannerEntry, type SocialPlatform } from '@/lib/social/scheduler';
import AdminModuleHeader from './ui/AdminModuleHeader';
import AdminPanel from './ui/AdminPanel';

type Item = { id: string; title: string; kind: string; status: EditorialStatus; publish_at: string | null; author_name: string | null; owner_email: string | null; notes: string | null; ref_url: string | null };
type Post = { id: string; editorial_item_id: string | null; platforms: SocialPlatform[]; body: string; hashtags: string[]; media_url: string | null; status: EditorialStatus; scheduled_at: string | null; published_url: string | null; author_name: string | null };
type Data = { items: Item[]; posts: Post[]; entries: PlannerEntry[] };

const input = 'w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm dark:bg-black dark:border-white/30';
const btn = 'inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[10px] font-black uppercase tracking-widest transition disabled:opacity-50 border border-stone-300';
const toLocal = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date(iso).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '');
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : null);
const STATUS_COLOR: Record<EditorialStatus, string> = {
  idea: 'bg-stone-100 text-stone-700', draft: 'bg-amber-100 text-amber-800', review: 'bg-sky-100 text-sky-800', scheduled: 'bg-violet-100 text-violet-800', published: 'bg-green-100 text-green-800',
};
const EMPTY_ITEM = { title: '', kind: 'article', status: 'idea' as EditorialStatus, publish_at: '', author_name: '', owner_email: '', notes: '', ref_url: '' };
const EMPTY_POST = { editorial_item_id: '', platforms: ['instagram'] as SocialPlatform[], body: '', hashtags: '', media_url: '', status: 'draft' as EditorialStatus, scheduled_at: '', published_url: '', author_name: '' };

/** Redakční kalendář: kanban podle stavu, měsíční kalendář a plánovač příspěvků na IG/FB/LinkedIn. */
export default function EditorialCalendarTab({ readOnly }: { readOnly?: boolean }) {
  const t = useDictionary().editorialCalendar as Record<string, string>;
  const { showToast } = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin_editorial'], queryFn: () => authJson<Data>('/api/admin/editorial') });
  const [view, setView] = useState<'kanban' | 'calendar'>('kanban');
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [item, setItem] = useState<(typeof EMPTY_ITEM & { id?: string }) | null>(null);
  const [post, setPost] = useState<(typeof EMPTY_POST & { id?: string }) | null>(null);
  const [busy, setBusy] = useState(false);

  const call = async (json: Record<string, unknown>, ok?: string) => {
    setBusy(true);
    try {
      const r = await authJson<{ warnings?: string[] }>('/api/admin/editorial', { method: 'POST', json });
      await qc.invalidateQueries({ queryKey: ['admin_editorial'] });
      if (r.warnings?.length) showToast(r.warnings.map((w) => t[`warn_${w}`] || w).join(' · '), 'error');
      else if (ok) showToast(ok, 'success');
      return true;
    } catch (e) {
      const code = e instanceof Error ? e.message : 'Error';
      showToast(t[`err_${code}`] || code, 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const entries = q.data?.entries || [];
  const open = (e: PlannerEntry) => {
    if (e.readOnly || readOnly) return;
    if (e.source === 'editorial') {
      const i = q.data?.items.find((x) => x.id === e.id);
      if (i) setItem({ id: i.id, title: i.title, kind: i.kind, status: i.status, publish_at: toLocal(i.publish_at), author_name: i.author_name || '', owner_email: i.owner_email || '', notes: i.notes || '', ref_url: i.ref_url || '' });
    } else if (e.source === 'social') {
      const p = q.data?.posts.find((x) => x.id === e.id);
      if (p) setPost({ id: p.id, editorial_item_id: p.editorial_item_id || '', platforms: p.platforms, body: p.body, hashtags: p.hashtags.map((h) => `#${h}`).join(' '), media_url: p.media_url || '', status: p.status, scheduled_at: toLocal(p.scheduled_at), published_url: p.published_url || '', author_name: p.author_name || '' });
    }
  };

  const days = useMemo(() => {
    const first = new Date(month);
    const offset = (first.getDay() + 6) % 7; // pondělí první
    const start = new Date(first.getFullYear(), first.getMonth(), 1 - offset);
    return Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
  }, [month]);
  const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  const byDay = useMemo(() => {
    const m = new Map<string, PlannerEntry[]>();
    for (const e of entries) if (e.date) { const k = dayKey(new Date(e.date)); m.set(k, [...(m.get(k) || []), e]); }
    return m;
  }, [entries]);

  const chip = (e: PlannerEntry) => (
    <button key={`${e.source}-${e.id}`} type="button" onClick={() => open(e)} title={e.title}
      className={`block w-full truncate rounded-lg px-2 py-1 text-left text-[11px] font-bold ${STATUS_COLOR[e.status]} ${e.readOnly ? 'opacity-70' : ''}`}>
      {t[`source_${e.source}`]} · {e.platforms?.length ? `${e.platforms.map((p) => t[`platform_${p}`] || p).join('/')} · ` : ''}{e.title}
    </button>
  );

  const postLen = post ? `${post.body}${post.hashtags ? `\n\n${post.hashtags}` : ''}`.length : 0;
  const postLimit = post ? Math.min(...post.platforms.map((p) => PLATFORM_LIMITS[p])) : 0;

  return (
    <div className="space-y-6">
      <AdminModuleHeader
        title={t.title}
        description={t.description}
        actions={
          <>
            {(['kanban', 'calendar'] as const).map((v) => (
              <button key={v} type="button" onClick={() => setView(v)} className={`${btn} ${view === v ? 'bg-black text-white dark:bg-white dark:text-black' : ''}`}>{t[`view_${v}`]}</button>
            ))}
            {!readOnly ? (
              <>
                <button type="button" className={btn} onClick={() => { setPost(null); setItem(EMPTY_ITEM); }}><Plus size={14} /> {t.newItem}</button>
                <button type="button" className={btn} onClick={() => { setItem(null); setPost(EMPTY_POST); }}><Plus size={14} /> {t.newPost}</button>
              </>
            ) : null}
          </>
        }
      />

      {item ? (
        <AdminPanel className="grid gap-3 p-5 md:grid-cols-2">
          <label className="text-xs font-bold md:col-span-2">{t.fieldTitle}<input className={input} maxLength={300} value={item.title} onChange={(e) => setItem({ ...item, title: e.target.value })} /></label>
          <label className="text-xs font-bold">{t.fieldKind}<select className={input} value={item.kind} onChange={(e) => setItem({ ...item, kind: e.target.value })}>{EDITORIAL_KINDS.map((k) => <option key={k} value={k}>{t[`kind_${k}`] || k}</option>)}</select></label>
          <label className="text-xs font-bold">{t.fieldStatus}<select className={input} value={item.status} onChange={(e) => setItem({ ...item, status: e.target.value as EditorialStatus })}>{EDITORIAL_STATUSES.map((s) => <option key={s} value={s}>{t[`status_${s}`]}</option>)}</select></label>
          <label className="text-xs font-bold">{t.fieldDate}<input type="datetime-local" className={input} value={item.publish_at} onChange={(e) => setItem({ ...item, publish_at: e.target.value })} /></label>
          <label className="text-xs font-bold">{t.fieldAuthor}<input className={input} maxLength={160} value={item.author_name} onChange={(e) => setItem({ ...item, author_name: e.target.value })} /></label>
          <label className="text-xs font-bold">{t.fieldOwner}<input type="email" className={input} maxLength={320} value={item.owner_email} onChange={(e) => setItem({ ...item, owner_email: e.target.value })} /></label>
          <label className="text-xs font-bold">{t.fieldLink}<input className={input} maxLength={1000} value={item.ref_url} onChange={(e) => setItem({ ...item, ref_url: e.target.value })} /></label>
          <label className="text-xs font-bold md:col-span-2">{t.fieldNotes}<textarea rows={3} className={input} maxLength={5000} value={item.notes} onChange={(e) => setItem({ ...item, notes: e.target.value })} /></label>
          <div className="flex flex-wrap gap-2 md:col-span-2">
            <button type="button" disabled={busy || item.title.trim().length < 2} className={`${btn} bg-green-600 text-white`}
              onClick={() => { const { id, ...rest } = item; void call({ action: 'item_save', id, item: { ...rest, publish_at: fromLocal(rest.publish_at) } }, t.saved).then((ok) => ok && setItem(null)); }}>
              <Save size={14} /> {t.save}
            </button>
            {item.id ? <button type="button" disabled={busy} className={`${btn} text-red-700`} onClick={() => { if (window.confirm(t.deleteConfirm)) void call({ action: 'item_delete', id: item.id }).then((ok) => ok && setItem(null)); }}><Trash2 size={14} /> {t.delete}</button> : null}
            <button type="button" className={btn} onClick={() => setItem(null)}><X size={14} /> {t.cancel}</button>
          </div>
        </AdminPanel>
      ) : null}

      {post ? (
        <AdminPanel className="grid gap-3 p-5 md:grid-cols-2">
          <fieldset className="md:col-span-2">
            <legend className="text-xs font-bold">{t.fieldPlatforms}</legend>
            <div className="mt-1 flex flex-wrap gap-3">
              {SOCIAL_PLATFORMS.map((p) => (
                <label key={p} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={post.platforms.includes(p)} onChange={(e) => setPost({ ...post, platforms: e.target.checked ? [...post.platforms, p] : post.platforms.filter((x) => x !== p) })} /> {t[`platform_${p}`]}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="text-xs font-bold md:col-span-2">{t.fieldBody}
            <textarea rows={6} className={input} maxLength={5000} value={post.body} onChange={(e) => setPost({ ...post, body: e.target.value })} />
            <span className={`text-[11px] ${postLen > postLimit ? 'text-red-600' : 'text-stone-500'}`}>{postLen} / {postLimit || '–'}</span>
          </label>
          <label className="text-xs font-bold md:col-span-2">{t.fieldHashtags}<input className={input} placeholder="#pupen #czu #fappz" value={post.hashtags} onChange={(e) => setPost({ ...post, hashtags: e.target.value })} /></label>
          <label className="text-xs font-bold">{t.fieldStatus}<select className={input} value={post.status} onChange={(e) => setPost({ ...post, status: e.target.value as EditorialStatus })}>{EDITORIAL_STATUSES.map((s) => <option key={s} value={s}>{t[`status_${s}`]}</option>)}</select></label>
          <label className="text-xs font-bold">{t.fieldDate}<input type="datetime-local" className={input} value={post.scheduled_at} onChange={(e) => setPost({ ...post, scheduled_at: e.target.value })} /></label>
          <label className="text-xs font-bold">{t.fieldAuthor}<input className={input} maxLength={160} value={post.author_name} onChange={(e) => setPost({ ...post, author_name: e.target.value })} /></label>
          <label className="text-xs font-bold">{t.fieldItem}
            <select className={input} value={post.editorial_item_id} onChange={(e) => setPost({ ...post, editorial_item_id: e.target.value })}>
              <option value="">–</option>
              {(q.data?.items || []).map((i) => <option key={i.id} value={i.id}>{i.title}</option>)}
            </select>
          </label>
          <label className="text-xs font-bold">{t.fieldMedia}<input className={input} maxLength={1000} value={post.media_url} onChange={(e) => setPost({ ...post, media_url: e.target.value })} /></label>
          <label className="text-xs font-bold">{t.fieldPublishedUrl}<input className={input} maxLength={1000} value={post.published_url} onChange={(e) => setPost({ ...post, published_url: e.target.value })} /></label>
          <div className="flex flex-wrap gap-2 md:col-span-2">
            <button type="button" disabled={busy || !post.platforms.length} className={`${btn} bg-green-600 text-white`}
              onClick={() => { const { id, ...rest } = post; void call({ action: 'post_save', id, post: { ...rest, scheduled_at: fromLocal(rest.scheduled_at) } }, t.saved).then((ok) => ok && setPost(null)); }}>
              <Save size={14} /> {t.save}
            </button>
            <button type="button" className={btn} onClick={() => void navigator.clipboard?.writeText(`${post.body}${post.hashtags ? `\n\n${post.hashtags}` : ''}`).then(() => showToast(t.copied, 'success'))}>{t.copy}</button>
            {post.id ? <button type="button" disabled={busy} className={`${btn} text-red-700`} onClick={() => { if (window.confirm(t.deleteConfirm)) void call({ action: 'post_delete', id: post.id }).then((ok) => ok && setPost(null)); }}><Trash2 size={14} /> {t.delete}</button> : null}
            <button type="button" className={btn} onClick={() => setPost(null)}><X size={14} /> {t.cancel}</button>
          </div>
        </AdminPanel>
      ) : null}

      {q.isLoading ? (
        <div className="flex justify-center p-10"><Loader2 className="animate-spin" /></div>
      ) : view === 'kanban' ? (
        <div className="grid gap-3 lg:grid-cols-5">
          {EDITORIAL_STATUSES.map((s) => {
            const col = entries.filter((e) => e.status === s);
            return (
              <div key={s}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  const [source, id] = e.dataTransfer.getData('text/plain').split(':');
                  if (!readOnly && id && (source === 'social' || source === 'editorial')) void call({ action: 'status', source, id, status: s });
                }}>
                <AdminPanel className="h-full space-y-2 p-3">
                <h3 className="flex items-center justify-between text-[10px] font-black uppercase tracking-widest">{t[`status_${s}`]}<span className="text-stone-400">{col.length}</span></h3>
                {col.map((e) => (
                  <div key={`${e.source}-${e.id}`} draggable={!e.readOnly && !readOnly} onDragStart={(ev) => ev.dataTransfer.setData('text/plain', `${e.source}:${e.id}`)}
                    className="rounded-xl border border-stone-200 bg-white p-2 text-xs dark:border-stone-700 dark:bg-stone-950">
                    <button type="button" className="w-full text-left" onClick={() => open(e)}>
                      <span className="font-black">{e.title}</span>
                      <span className="mt-1 block text-stone-500">
                        {t[`source_${e.source}`]}{e.platforms?.length ? ` · ${e.platforms.map((p) => t[`platform_${p}`] || p).join(', ')}` : ''}{e.date ? ` · ${new Date(e.date).toLocaleString()}` : ''}{e.author ? ` · ${e.author}` : ''}
                      </span>
                    </button>
                  </div>
                ))}
                </AdminPanel>
              </div>
            );
          })}
        </div>
      ) : (
        <AdminPanel className="space-y-3 p-4">
          <div className="flex items-center justify-between">
            <button type="button" className={btn} aria-label={t.prev} onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}><ChevronLeft size={14} /></button>
            <h3 className="text-sm font-black capitalize">{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h3>
            <button type="button" className={btn} aria-label={t.next} onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}><ChevronRight size={14} /></button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-xs">
            {days.map((d) => {
              const list = byDay.get(dayKey(d)) || [];
              const other = d.getMonth() !== month.getMonth();
              const today = dayKey(d) === dayKey(new Date());
              return (
                <div key={d.toISOString()} className={`min-h-[90px] space-y-1 rounded-lg border p-1 ${other ? 'opacity-40' : ''} ${today ? 'border-green-600' : 'border-stone-100 dark:border-stone-800'}`}>
                  <div className="text-right text-[10px] font-black text-stone-400">{d.getDate()}</div>
                  {list.slice(0, 4).map(chip)}
                  {list.length > 4 ? <div className="text-[10px] text-stone-500">+{list.length - 4}</div> : null}
                </div>
              );
            })}
          </div>
          {entries.some((e) => !e.date) ? (
            <div>
              <h4 className="mb-1 text-[10px] font-black uppercase tracking-widest text-stone-500">{t.unscheduled}</h4>
              <div className="grid gap-1 sm:grid-cols-3">{entries.filter((e) => !e.date).map(chip)}</div>
            </div>
          ) : null}
        </AdminPanel>
      )}
    </div>
  );
}
