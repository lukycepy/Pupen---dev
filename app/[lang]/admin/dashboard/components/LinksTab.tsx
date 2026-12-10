'use client';

import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BarChart3, Copy, Dices, Link as LinkIcon, Lock, Pencil, Plus, Save, Trash2, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/app/context/ToastContext';
import ConfirmModal from '@/app/components/ConfirmModal';
import Dialog from '@/app/components/ui/Dialog';
import AdminModuleHeader from './ui/AdminModuleHeader';
import AdminPanel from './ui/AdminPanel';
import { SkeletonTabContent } from '../../../components/Skeleton';

type ShortLink = {
  id: string;
  created_at: string;
  slug: string;
  target_url: string;
  title: string | null;
  note: string | null;
  is_active: boolean;
  expires_at: string | null;
  has_password: boolean;
  click_count: number;
  last_clicked_at: string | null;
  created_by_email: string | null;
};

type FormState = {
  id: string | null;
  slug: string;
  target_url: string;
  title: string;
  note: string;
  is_active: boolean;
  expires_at: string;
  password: string;
  clearPassword: boolean;
  has_password: boolean;
};

const EMPTY_FORM: FormState = {
  id: null,
  slug: '',
  target_url: '',
  title: '',
  note: '',
  is_active: true,
  expires_at: '',
  password: '',
  clearPassword: false,
  has_password: false,
};

const SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

async function authFetch(url: string, init?: RequestInit) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Unauthorized');
  const res = await fetch(url, {
    ...init,
    headers: { ...(init?.headers || {}), Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.error || 'Error');
  return json;
}

function randomSlug(length = 8) {
  const alphabet = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

function toLocalInput(iso: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function LinkStats({ linkId, lang }: { linkId: string; lang: 'cs' | 'en' }) {
  const q = useQuery({
    queryKey: ['admin_link_stats', linkId],
    queryFn: () => authFetch(`/api/admin/links?id=${encodeURIComponent(linkId)}&days=30`),
  });
  const series = useMemo(() => {
    const byDay = new Map<string, number>();
    for (const r of (q.data?.stats || []) as Array<{ day: string; clicks: number }>) byDay.set(String(r.day), Number(r.clicks) || 0);
    const out: Array<{ day: string; clicks: number }> = [];
    const days = Number(q.data?.days || 30);
    // Referenční čas = okamžik načtení dat (čisté vůči renderu).
    const ref = q.dataUpdatedAt || 0;
    if (!ref) return out;
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(ref - i * 86400_000);
      const key = d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Prague' });
      out.push({ day: key, clicks: byDay.get(key) || 0 });
    }
    return out;
  }, [q.data, q.dataUpdatedAt]);
  const max = Math.max(1, ...series.map((s) => s.clicks));
  const total = series.reduce((a, s) => a + s.clicks, 0);

  if (q.isLoading) return <div className="text-xs font-bold text-stone-400 py-4">{lang === 'en' ? 'Loading…' : 'Načítám…'}</div>;
  if (q.error) return <div className="text-xs font-bold text-red-600 py-4">{(q.error as Error).message}</div>;

  return (
    <div className="pt-4 space-y-2">
      <div className="text-[10px] font-black uppercase tracking-widest text-stone-400">
        {lang === 'en' ? `Last 30 days: ${total} clicks` : `Posledních 30 dní: ${total} prokliků`}
      </div>
      <div className="flex items-end gap-[3px] h-28" role="img" aria-label={lang === 'en' ? 'Daily clicks' : 'Denní prokliky'}>
        {series.map((s) => (
          <div key={s.day} className="flex-1 h-full flex items-end" title={`${s.day}: ${s.clicks}`}>
            <div
              className={`w-full rounded-t ${s.clicks ? 'bg-green-600' : 'bg-stone-100'}`}
              style={{ height: `${s.clicks ? Math.max(4, (s.clicks / max) * 100) : 3}%` }}
            />
          </div>
        ))}
      </div>
      <div className="flex justify-between text-[10px] font-bold text-stone-400">
        <span>{series[0]?.day}</span>
        <span>{series[series.length - 1]?.day}</span>
      </div>
    </div>
  );
}

export default function LinksTab({ dict, readOnly = false }: { dict: any; readOnly?: boolean }) {
  const t = dict?.adminLinks && typeof dict.adminLinks === 'object' ? dict.adminLinks : {};
  const lang: 'cs' | 'en' = typeof window !== 'undefined' && window.location.pathname.startsWith('/en') ? 'en' : 'cs';
  const { showToast } = useToast();
  const qc = useQueryClient();
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [formOpen, setFormOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<ShortLink | null>(null);
  const [filter, setFilter] = useState('');

  const base = useMemo(() => {
    const env = String(process.env.NEXT_PUBLIC_SITE_URL || '').replace(/\/+$/, '');
    if (env) return env;
    return typeof window !== 'undefined' ? window.location.origin : '';
  }, []);
  const shortUrl = (slug: string) => `${base}/link/${slug}`;

  const q = useQuery({ queryKey: ['admin_links'], queryFn: () => authFetch('/api/admin/links') });
  const nowMs = q.dataUpdatedAt || 0;
  const links: ShortLink[] = useMemo(() => (Array.isArray(q.data?.links) ? q.data.links : []), [q.data]);
  const filtered = useMemo(() => {
    const f = filter.trim().toLowerCase();
    if (!f) return links;
    return links.filter((l) => [l.slug, l.target_url, l.title || ''].some((x) => x.toLowerCase().includes(f)));
  }, [filter, links]);

  const saveMutation = useMutation({
    mutationFn: async (f: FormState) =>
      authFetch('/api/admin/links', {
        method: 'POST',
        body: JSON.stringify({
          id: f.id,
          slug: f.slug.trim(),
          target_url: f.target_url.trim(),
          title: f.title,
          note: f.note,
          is_active: f.is_active,
          expires_at: f.expires_at ? new Date(f.expires_at).toISOString() : null,
          password: f.password || undefined,
          clearPassword: f.clearPassword,
        }),
      }),
    onSuccess: (json: any) => {
      qc.invalidateQueries({ queryKey: ['admin_links'] });
      showToast(`${t.saved || 'Uloženo'}: /link/${json?.link?.slug || ''}`, 'success');
      setFormOpen(false);
      setForm(EMPTY_FORM);
    },
    onError: (e: any) => showToast(e?.message || 'Chyba', 'error'),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => authFetch(`/api/admin/links?id=${encodeURIComponent(id)}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin_links'] });
      showToast(t.deleted || 'Smazáno', 'success');
    },
    onError: (e: any) => showToast(e?.message || 'Chyba', 'error'),
  });

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(t.copied || 'Zkopírováno', 'success');
    } catch {
      showToast(text, 'info');
    }
  };

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setFormOpen(true);
  };

  const openEdit = (l: ShortLink) => {
    setForm({
      id: l.id,
      slug: l.slug,
      target_url: l.target_url,
      title: l.title || '',
      note: l.note || '',
      is_active: l.is_active,
      expires_at: toLocalInput(l.expires_at),
      password: '',
      clearPassword: false,
      has_password: l.has_password,
    });
    setFormOpen(true);
  };

  const slugInvalid = !!form.slug.trim() && !SLUG_RE.test(form.slug.trim());
  const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString(lang === 'en' ? 'en-GB' : 'cs-CZ') : '—');
  const inputCls =
    'w-full bg-stone-50 border-none rounded-2xl px-5 py-3 font-bold text-stone-700 focus:ring-2 focus:ring-green-500 transition';
  const labelCls = 'text-[10px] font-black uppercase tracking-widest text-stone-400 px-1';

  if (q.isLoading) return <SkeletonTabContent />;

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <AdminModuleHeader
        title={t.title || dict?.admin?.tabLinks || 'Zkracovač odkazů'}
        description={t.description || 'Krátké odkazy pupen.org/link/… s přehledem prokliků, volitelnou expirací a heslem.'}
        actions={
          !readOnly ? (
            <button
              type="button"
              onClick={openCreate}
              className="bg-green-600 text-white px-5 py-3 rounded-2xl font-black text-[10px] uppercase tracking-widest flex items-center gap-2 hover:bg-green-700 transition"
            >
              <Plus size={16} /> {t.add || 'Nový odkaz'}
            </button>
          ) : null
        }
      />

      {q.error ? <AdminPanel className="p-6 text-sm font-bold text-red-700">{(q.error as Error).message}</AdminPanel> : null}

      <AdminPanel className="p-6 space-y-4">
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder={t.filter || 'Hledat podle slugu, cíle nebo názvu…'}
          className={inputCls}
        />

        {filtered.length === 0 ? (
          <div className="py-10 text-center text-stone-400 font-bold uppercase tracking-widest text-xs">{t.empty || 'Zatím žádné odkazy.'}</div>
        ) : (
          <div className="grid gap-3">
            {filtered.map((l) => {
              const expired = !!l.expires_at && new Date(l.expires_at).getTime() <= nowMs;
              return (
                <div key={l.id} className={`rounded-[2rem] border border-stone-100 bg-stone-50 px-6 py-5 ${!l.is_active || expired ? 'opacity-70' : ''}`}>
                  <div className="flex flex-col md:flex-row md:items-center gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-black text-stone-900">/link/{l.slug}</span>
                        {l.title ? <span className="text-sm font-bold text-stone-500 truncate">{l.title}</span> : null}
                        {l.has_password ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-stone-900 text-white text-[9px] font-black uppercase tracking-widest">
                            <Lock size={10} /> {t.passwordBadge || 'heslo'}
                          </span>
                        ) : null}
                        {!l.is_active ? (
                          <span className="px-2 py-0.5 rounded-full bg-stone-200 text-stone-600 text-[9px] font-black uppercase tracking-widest">
                            {t.inactive || 'vypnuto'}
                          </span>
                        ) : null}
                        {l.expires_at ? (
                          <span
                            className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-widest ${
                              expired ? 'bg-red-100 text-red-700' : 'bg-amber-50 text-amber-700'
                            }`}
                          >
                            {expired ? t.expired || 'expirováno' : `${t.expires || 'platí do'} ${fmt(l.expires_at)}`}
                          </span>
                        ) : null}
                      </div>
                      <div className="text-xs font-medium text-stone-500 truncate mt-1" title={l.target_url}>
                        → {l.target_url}
                      </div>
                      <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 mt-2">
                        {(t.clicks || '{count} prokliků').replace('{count}', String(l.click_count || 0))} • {t.lastClick || 'poslední'}: {fmt(l.last_clicked_at)}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => copy(shortUrl(l.slug))}
                        className="p-3 rounded-2xl border bg-white border-stone-200 text-stone-700 hover:bg-stone-100 transition"
                        title={t.copy || 'Kopírovat odkaz'}
                        aria-label={t.copy || 'Kopírovat odkaz'}
                      >
                        <Copy size={16} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setStatsOpen((cur) => (cur === l.id ? null : l.id))}
                        className={`p-3 rounded-2xl border transition ${
                          statsOpen === l.id ? 'bg-green-600 text-white border-green-600' : 'bg-white border-stone-200 text-stone-700 hover:bg-stone-100'
                        }`}
                        title={t.stats || 'Statistiky'}
                        aria-label={t.stats || 'Statistiky'}
                      >
                        <BarChart3 size={16} />
                      </button>
                      {!readOnly ? (
                        <>
                          <button
                            type="button"
                            onClick={() => openEdit(l)}
                            className="p-3 rounded-2xl border bg-white border-stone-200 text-stone-700 hover:bg-stone-100 transition"
                            title={t.edit || 'Upravit'}
                            aria-label={t.edit || 'Upravit'}
                          >
                            <Pencil size={16} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setToDelete(l)}
                            className="p-3 rounded-2xl border bg-red-50 border-red-200 text-red-700 hover:bg-red-100 transition"
                            title={t.delete || 'Smazat'}
                            aria-label={t.delete || 'Smazat'}
                          >
                            <Trash2 size={16} />
                          </button>
                        </>
                      ) : null}
                    </div>
                  </div>
                  {statsOpen === l.id ? <LinkStats linkId={l.id} lang={lang} /> : null}
                </div>
              );
            })}
          </div>
        )}
      </AdminPanel>

      <Dialog
        open={formOpen}
        onClose={() => setFormOpen(false)}
        overlayClassName="fixed inset-0 z-[30000] flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-6"
        panelClassName="w-full max-w-2xl rounded-t-[2rem] border-2 border-black bg-white p-6 sm:rounded-[2.5rem] sm:p-8 dark:border-white dark:bg-black max-h-[92dvh] overflow-y-auto"
      >
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (slugInvalid || !form.target_url.trim()) return;
            saveMutation.mutate(form);
          }}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 text-xl font-black text-stone-900 dark:text-white">
              <LinkIcon size={22} className="text-green-600" /> {form.id ? t.editTitle || 'Upravit odkaz' : t.add || 'Nový odkaz'}
            </div>
            <button type="button" onClick={() => setFormOpen(false)} className="p-2 rounded-full border-2 border-stone-200 hover:bg-stone-50" aria-label="Zavřít">
              <X size={18} />
            </button>
          </div>

          <div className="space-y-2">
            <label className={labelCls} htmlFor="link-slug">
              {t.slugLabel || 'Slug (prázdné = automaticky)'}
            </label>
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-stone-400 shrink-0">/link/</span>
              <input
                id="link-slug"
                value={form.slug}
                onChange={(e) => setForm({ ...form, slug: e.target.value.trim() })}
                placeholder="ples"
                className={inputCls}
              />
              <button
                type="button"
                onClick={() => setForm({ ...form, slug: randomSlug() })}
                className="shrink-0 p-3 rounded-2xl border bg-white border-stone-200 text-stone-700 hover:bg-stone-100 transition"
                title={t.generate || 'Vygenerovat'}
                aria-label={t.generate || 'Vygenerovat'}
              >
                <Dices size={16} />
              </button>
            </div>
            {slugInvalid ? (
              <div className="text-xs font-bold text-red-600 px-1">
                {t.slugInvalid || 'Jen písmena bez diakritiky, číslice, „-“ a „_“ (max. 64 znaků).'}
              </div>
            ) : form.slug ? (
              <div className="text-xs font-bold text-stone-400 px-1">{shortUrl(form.slug)}</div>
            ) : null}
          </div>

          <div className="space-y-2">
            <label className={labelCls} htmlFor="link-target">
              {t.targetLabel || 'Cílová adresa'}
            </label>
            <input
              id="link-target"
              required
              value={form.target_url}
              onChange={(e) => setForm({ ...form, target_url: e.target.value })}
              placeholder="https://… nebo /cs/akce/…"
              className={inputCls}
            />
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className={labelCls} htmlFor="link-title">
                {t.titleLabel || 'Název (interní)'}
              </label>
              <input id="link-title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className={inputCls} />
            </div>
            <div className="space-y-2">
              <label className={labelCls} htmlFor="link-expires">
                {t.expiresLabel || 'Expirace (volitelné)'}
              </label>
              <input
                id="link-expires"
                type="datetime-local"
                value={form.expires_at}
                onChange={(e) => setForm({ ...form, expires_at: e.target.value })}
                className={inputCls}
              />
            </div>
          </div>

          <div className="space-y-2">
            <label className={labelCls} htmlFor="link-password">
              {form.has_password ? t.passwordChangeLabel || 'Nové heslo (prázdné = beze změny)' : t.passwordLabel || 'Heslo (volitelné)'}
            </label>
            <input
              id="link-password"
              type="password"
              autoComplete="new-password"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value, clearPassword: false })}
              className={inputCls}
            />
            {form.has_password ? (
              <label className="flex items-center gap-2 text-xs font-bold text-stone-600 px-1">
                <input
                  type="checkbox"
                  className="accent-green-600"
                  checked={form.clearPassword}
                  onChange={(e) => setForm({ ...form, clearPassword: e.target.checked, password: '' })}
                />
                {t.clearPassword || 'Odstranit heslo'}
              </label>
            ) : null}
          </div>

          <div className="space-y-2">
            <label className={labelCls} htmlFor="link-note">
              {t.noteLabel || 'Poznámka'}
            </label>
            <textarea id="link-note" rows={2} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} className={inputCls} />
          </div>

          <label className="flex items-center gap-2 text-sm font-bold text-stone-700 px-1">
            <input type="checkbox" className="accent-green-600 h-4 w-4" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />
            {t.activeLabel || 'Aktivní'}
          </label>

          <button
            type="submit"
            disabled={saveMutation.isPending || slugInvalid || !form.target_url.trim()}
            className="w-full bg-green-600 text-white py-4 rounded-2xl font-black uppercase tracking-widest text-[10px] hover:bg-green-700 transition flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <Save size={16} /> {t.save || 'Uložit'}
          </button>
        </form>
      </Dialog>

      <ConfirmModal
        isOpen={!!toDelete}
        onClose={() => setToDelete(null)}
        onConfirm={() => {
          if (toDelete) deleteMutation.mutate(toDelete.id);
          setToDelete(null);
        }}
        title={t.deleteTitle || 'Smazat odkaz?'}
        message={`/link/${toDelete?.slug || ''} – ${t.deleteMessage || 'odkaz i jeho statistiky budou trvale smazány.'}`}
      />
    </div>
  );
}
