'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ExternalLink, Plus, RotateCcw, Save, Trash2 } from 'lucide-react';
import FormField from '@/app/components/ui/FormField';
import Notice from '@/app/components/ui/Notice';
import { checkboxClass, dangerButtonClass, primaryButtonClass, secondaryButtonClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useToast } from '@/app/context/ToastContext';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { ApiError, authFetch } from '@/lib/auth-fetch';
import { ARTICLE_CATEGORIES, ARTICLE_STATUSES, SLUG_RE, TAG_RE, articleQuality, isFuture, type Article, type ArticleCategory, type ArticleStatus } from '@/lib/content';
import { fmt } from '@/lib/format';
import { ADMIN_OVERVIEW_QUERY_KEY } from './DashboardTab';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { Bilingual, CheckboxField, DateTimeField, EditorCard, ImageField, ListTrashSwitch, QualityPanel, SelectField, StatusPill, TextArea, TrashHint } from './editor';
import { useDraftAutosave } from './useDraftAutosave';
import { useAuth } from '@/app/context/AuthContext';
import { useEditLock } from './useEditLock';
import { LoadError, Loading, cardClass, formatDateTime } from './shared';
import SavedViews from './SavedViews';
import { BulkBar, downloadCsv, useSelection } from './bulk';

type Feedback = Record<string, { yes: number; no: number }>;
type ListResponse = { items: Article[]; feedback?: Feedback; canEdit: boolean; canApprove: boolean };
type Action = 'save' | 'submit' | 'publish' | 'reject' | 'unpublish' | 'archive' | 'trash' | 'restore';

const LIST_KEY = ['admin', 'news'] as const;

const STATUS_TONE: Record<ArticleStatus, 'neutral' | 'green' | 'amber' | 'red'> = {
  draft: 'neutral',
  pending_review: 'amber',
  published: 'green',
  archived: 'red',
};

/** Aktuality v adminu (WEB-004/005/006/047, ADM-019, ADM-051). */
export default function NewsTab() {
  const t = useDictionary().admin;
  const errorMessage = useAdminErrorMessage();
  const [trash, setTrash] = useState(false);
  const [editing, setEditing] = useState<Article | 'new' | null>(null);
  const query = useQuery({ queryKey: [...LIST_KEY, trash], queryFn: () => authFetch<ListResponse>(`/api/admin/news${trash ? '?trash=1' : ''}`) });

  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  const { items, canEdit, canApprove } = query.data;
  const feedback = query.data.feedback ?? {};

  if (editing) {
    return <ArticleEditor initial={editing === 'new' ? null : editing} canEdit={canEdit} canApprove={canApprove} onClose={() => setEditing(null)} onSaved={(a) => setEditing(a)} />;
  }

  return (
    <div className="space-y-6">
      {!canEdit ? <Notice tone="info">{t.editor.readOnly}</Notice> : null}
      <ListTrashSwitch
        trash={trash}
        onChange={setTrash}
        extra={
          canEdit && !trash ? (
            <button type="button" className={smallButtonClass} onClick={() => setEditing('new')}>
              <Plus size={14} aria-hidden="true" />
              {t.news.newArticle}
            </button>
          ) : null
        }
      />
      {trash ? <TrashHint /> : null}
      {trash ? <TrashList items={items} canEdit={canEdit} /> : <ArticleList items={items} feedback={feedback} onEdit={setEditing} canEdit={canEdit} canApprove={canApprove} />}
    </div>
  );
}

function ArticleList({ items, feedback, onEdit, canEdit, canApprove }: { items: Article[]; feedback: Feedback; onEdit: (a: Article) => void; canEdit: boolean; canApprove: boolean }) {
  const selection = useSelection();
  const queryClient = useQueryClient();
  const dict = useDictionary();
  const lang = useLang();
  const t = dict.admin;
  const [status, setStatus] = useState<ArticleStatus | ''>('');
  const [search, setSearch] = useState('');
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((a) => (!status || a.status === status) && (!q || `${a.title_cs} ${a.title_en} ${a.slug} ${a.tags.join(' ')}`.toLowerCase().includes(q)));
  }, [items, status, search]);
  const pending = items.filter((a) => a.status === 'pending_review').length;
  // Hromadně jen to, co je zrovna vidět po filtrování.
  const chosen = filtered.filter((a) => selection.selected.includes(a.id));
  const act = (action: 'publish' | 'archive' | 'trash') => () => chosen.map((a) => authFetch(`/api/admin/news/${a.id}`, { method: 'PATCH', body: JSON.stringify({ action }) }));
  const bulkActions = [
    ...(canEdit && canApprove ? (['publish', 'archive'] as const) : []),
    ...(canEdit ? (['trash'] as const) : []),
  ].map((action) => ({ label: t.bulk[action], confirm: fmt(t.bulk.confirm, { action: t.bulk[action], count: chosen.length }), run: act(action) }));

  return (
    <div className={cardClass}>
      <div className="mb-5 grid gap-4 md:grid-cols-[1fr_16rem]">
        <FormField label={t.editor.search} type="search" value={search} onChange={(e) => setSearch(e.target.value)} />
        <SelectField
          label={t.news.statusFilter}
          value={status}
          onChange={setStatus}
          options={[{ value: '' as const, label: t.news.allStatuses }, ...ARTICLE_STATUSES.map((s) => ({ value: s, label: dict.taxonomy.articleStatuses[s] }))]}
        />
      </div>
      <div className="mb-4 space-y-3">
        <SavedViews
          tableKey="views.news"
          current={{ q: search, status }}
          onApply={(f) => {
            setSearch(f.q ?? '');
            setStatus((f.status ?? '') as ArticleStatus | '');
          }}
        />
        <BulkBar
          count={chosen.length}
          actions={[
            ...bulkActions,
            { label: t.bulk.exportCsv, run: () => downloadCsv('aktuality.csv', [[t.news.colTitle, 'slug', t.news.colStatus], ...chosen.map((a) => [a.title_cs, a.slug, dict.taxonomy.articleStatuses[a.status]])]) },
          ]}
          onDone={() => {
            selection.clear();
            void queryClient.invalidateQueries({ queryKey: LIST_KEY });
          }}
        />
      </div>
      {pending ? <p className="mb-4 text-xs font-black uppercase tracking-[0.12em] text-amber-700 dark:text-amber-300">{fmt(t.news.pendingCount, { count: pending })}</p> : null}
      {filtered.length === 0 ? (
        <p className="text-sm font-medium text-stone-500 dark:text-stone-400">{t.editor.emptyList}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <thead>
              <tr className="border-b-2 border-black text-[11px] font-black uppercase tracking-[0.12em] text-stone-600 dark:border-white dark:text-stone-300">
                <th scope="col" className="w-10 py-2">
                  <input type="checkbox" className={checkboxClass} aria-label={t.bulk.selectAll} checked={chosen.length === filtered.length} onChange={(e) => selection.setAll(filtered.map((a) => a.id), e.target.checked)} />
                </th>
                <th scope="col" className="py-2 pr-4">{t.news.colTitle}</th>
                <th scope="col" className="py-2 pr-4">{t.news.colCategory}</th>
                <th scope="col" className="py-2 pr-4">{t.news.colStatus}</th>
                <th scope="col" className="py-2 pr-4">{t.news.colPublished}</th>
                <th scope="col" className="py-2">{t.news.colHelpful}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((a) => {
                const scheduled = a.status === 'published' && isFuture(a.published_at);
                return (
                  <tr key={a.id} className="border-b border-stone-200 last:border-0 dark:border-stone-800">
                    <td className="py-3">
                      <input type="checkbox" className={checkboxClass} aria-label={fmt(t.bulk.selectRow, { name: a.title_cs })} checked={selection.selected.includes(a.id)} onChange={() => selection.toggle(a.id)} />
                    </td>
                    <td className="py-3 pr-4">
                      <button type="button" onClick={() => onEdit(a)} className="text-left font-bold text-black hover:text-green-700 hover:underline dark:text-white dark:hover:text-green-400">
                        {a.title_cs}
                        {a.is_featured ? <span className="ml-2"><StatusPill>{dict.newsPage.featured}</StatusPill></span> : null}
                      </button>
                      <p className="font-mono text-xs text-stone-500 dark:text-stone-400">{a.slug}</p>
                    </td>
                    <td className="py-3 pr-4 text-stone-700 dark:text-stone-300">{dict.taxonomy.articleCategories[a.category]}</td>
                    <td className="py-3 pr-4">
                      <StatusPill tone={STATUS_TONE[a.status]}>{dict.taxonomy.articleStatuses[a.status]}</StatusPill>
                    </td>
                    <td className="py-3 pr-4 text-stone-700 dark:text-stone-300">
                      {scheduled ? fmt(t.news.scheduled, { date: formatDateTime(a.published_at as string, lang) }) : a.published_at && a.status === 'published' ? formatDateTime(a.published_at, lang) : t.news.notPublished}
                    </td>
                    <td className="py-3 text-stone-700 dark:text-stone-300">
                      {feedback[a.id] ? fmt(t.news.helpfulCounts, { yes: feedback[a.id].yes, no: feedback[a.id].no }) : '–'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function TrashList({ items, canEdit }: { items: Article[]; canEdit: boolean }) {
  const t = useDictionary().admin;
  const lang = useLang();
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: ({ id, kind }: { id: string; kind: 'restore' | 'delete' }) =>
      kind === 'restore'
        ? authFetch(`/api/admin/news/${id}`, { method: 'PATCH', body: JSON.stringify({ action: 'restore' }) })
        : authFetch(`/api/admin/news/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: LIST_KEY });
      void queryClient.invalidateQueries({ queryKey: ADMIN_OVERVIEW_QUERY_KEY });
      showToast(t.editor.saved, 'success');
    },
    onError: (error) => showToast(errorMessage(error), 'error'),
  });

  if (!items.length) return <p className="text-sm font-medium text-stone-500 dark:text-stone-400">{t.editor.emptyTrash}</p>;
  return (
    <ul className="space-y-3">
      {items.map((a) => (
        <li key={a.id} className={`${cardClass} flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between`}>
          <div>
            <p className="font-bold text-black dark:text-white">{a.title_cs}</p>
            <p className="text-xs font-medium text-stone-500 dark:text-stone-400">{a.deleted_at ? formatDateTime(a.deleted_at, lang) : ''}</p>
          </div>
          {canEdit ? (
            <div className="flex flex-wrap gap-2">
              <button type="button" className={smallButtonClass} disabled={mutation.isPending} onClick={() => mutation.mutate({ id: a.id, kind: 'restore' })}>
                <RotateCcw size={14} aria-hidden="true" />
                {t.editor.restore}
              </button>
              <button
                type="button"
                className={dangerButtonClass}
                disabled={mutation.isPending}
                onClick={() => {
                  if (window.confirm(t.editor.confirmDelete)) mutation.mutate({ id: a.id, kind: 'delete' });
                }}
              >
                <Trash2 size={14} aria-hidden="true" />
                {t.editor.deleteForever}
              </button>
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

type Form = {
  slug: string;
  title_cs: string;
  title_en: string;
  excerpt_cs: string;
  excerpt_en: string;
  content_cs: string;
  content_en: string;
  category: ArticleCategory;
  tags: string;
  cover_image_url: string | null;
  is_featured: boolean;
  published_at: string | null;
};

function toForm(a: Article | null): Form {
  return {
    slug: a?.slug ?? '',
    title_cs: a?.title_cs ?? '',
    title_en: a?.title_en ?? '',
    excerpt_cs: a?.excerpt_cs ?? '',
    excerpt_en: a?.excerpt_en ?? '',
    content_cs: a?.content_cs ?? '',
    content_en: a?.content_en ?? '',
    category: a?.category ?? 'news',
    tags: a?.tags.join(', ') ?? '',
    cover_image_url: a?.cover_image_url ?? null,
    is_featured: a?.is_featured ?? false,
    published_at: a?.published_at ?? null,
  };
}

function ArticleEditor({
  initial,
  canEdit,
  canApprove,
  onClose,
  onSaved,
}: {
  initial: Article | null;
  canEdit: boolean;
  canApprove: boolean;
  onClose: () => void;
  onSaved: (a: Article) => void;
}) {
  const dict = useDictionary();
  const lang = useLang();
  const t = dict.admin;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<Form>(() => toForm(initial));
  const [force, setForce] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<'title_cs' | 'slug' | 'tags', string>>>({});

  useEffect(() => {
    setForm(toForm(initial));
    setForce(false);
  }, [initial]);

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => ({ ...f, [key]: value }));
  const baseline = React.useMemo(() => toForm(initial), [initial]);
  const draft = useDraftAutosave<Form>(`news:${initial?.id ?? 'new'}`, form, baseline, setForm, canEdit);
  const { profile } = useAuth();
  const lock = useEditLock('news', initial?.id, canEdit, profile?.role === 'superadmin');
  const status = initial?.status ?? 'draft';
  const locked = !canEdit || lock.blocked || (!canApprove && (status === 'published' || status === 'archived'));
  const tags = form.tags
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const issues = articleQuality({ cover_image_url: form.cover_image_url, excerpt_cs: form.excerpt_cs, content_cs: form.content_cs, title_en: form.title_en, content_en: form.content_en });

  const validate = () => {
    const next: typeof errors = {};
    if (!form.title_cs.trim()) next.title_cs = t.editor.required;
    if (form.slug && !SLUG_RE.test(form.slug)) next.slug = t.editor.invalidSlug;
    if (tags.length > 12 || tags.some((tag) => !TAG_RE.test(tag))) next.tags = t.editor.tagsHint;
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const fields = () => ({
    slug: form.slug || undefined,
    title_cs: form.title_cs.trim(),
    title_en: form.title_en.trim(),
    excerpt_cs: form.excerpt_cs.trim(),
    excerpt_en: form.excerpt_en.trim(),
    content_cs: form.content_cs,
    content_en: form.content_en,
    category: form.category,
    tags,
    cover_image_url: form.cover_image_url,
    is_featured: form.is_featured,
    published_at: form.published_at,
  });

  const mutation = useMutation({
    mutationFn: async (action: Action) => {
      if (!initial) return (await authFetch<{ item: Article }>('/api/admin/news', { method: 'POST', body: JSON.stringify(fields()) })).item;
      const withFields = action !== 'trash' && action !== 'restore' && !locked;
      const body = { action, ...(withFields ? { fields: fields() } : {}), ...(action === 'publish' && force ? { force: true } : {}) };
      return (await authFetch<{ item: Article }>(`/api/admin/news/${initial.id}`, { method: 'PATCH', body: JSON.stringify(body) })).item;
    },
    onSuccess: (item, action) => {
      void queryClient.invalidateQueries({ queryKey: LIST_KEY });
      void queryClient.invalidateQueries({ queryKey: ADMIN_OVERVIEW_QUERY_KEY });
      showToast(t.editor.saved, 'success');
      draft.clear();
      if (action === 'trash') onClose();
      else onSaved(item);
    },
    onError: (error) => showToast(error instanceof ApiError && error.code === 'quality_issues' ? t.errors.quality_issues : errorMessage(error), 'error'),
  });

  const run = (action: Action) => {
    if (action !== 'trash' && !validate()) return;
    if (action === 'trash' && !window.confirm(t.editor.confirmDelete)) return;
    mutation.mutate(action);
  };

  const busy = mutation.isPending;
  const published = status === 'published' && !!initial?.published_at && !isFuture(initial.published_at);

  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        run('save');
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={onClose} className={smallButtonClass}>
          <ArrowLeft size={14} aria-hidden="true" />
          {t.editor.back}
        </button>
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill tone={STATUS_TONE[status]}>{dict.taxonomy.articleStatuses[status]}</StatusPill>
          {initial ? <span className="text-xs font-medium text-stone-500 dark:text-stone-400">{fmt(t.editor.updatedAt, { date: formatDateTime(initial.updated_at, lang) })}</span> : null}
          {published && initial ? (
            <a href={`/${lang}/aktuality/${initial.slug}`} target="_blank" rel="noopener noreferrer" className={smallButtonClass}>
              <ExternalLink size={14} aria-hidden="true" />
              {t.editor.preview}
            </a>
          ) : null}
        </div>
      </div>

      {draft.notice}
      {lock.notice}
      {!canEdit ? <Notice tone="info">{t.editor.readOnly}</Notice> : locked ? <Notice tone="info">{t.news.approverOnly}</Notice> : null}

      <EditorCard title={initial ? t.editor.edit : t.news.newArticle}>
        <Bilingual>
          <FormField label={t.editor.title} value={form.title_cs} onChange={(e) => set('title_cs', e.target.value)} maxLength={200} required disabled={locked} error={errors.title_cs} />
          <FormField label={t.editor.title} value={form.title_en} onChange={(e) => set('title_en', e.target.value)} maxLength={200} disabled={locked} hint={t.editor.englishHint} />
        </Bilingual>
        <Bilingual>
          <TextArea label={t.editor.excerpt} value={form.excerpt_cs} onChange={(v) => set('excerpt_cs', v)} rows={3} maxLength={500} disabled={locked} />
          <TextArea label={t.editor.excerpt} value={form.excerpt_en} onChange={(v) => set('excerpt_en', v)} rows={3} maxLength={500} disabled={locked} />
        </Bilingual>
        <Bilingual>
          <TextArea label={t.editor.content} value={form.content_cs} onChange={(v) => set('content_cs', v)} rows={14} maxLength={50000} disabled={locked} hint={t.editor.contentHint} />
          <TextArea label={t.editor.content} value={form.content_en} onChange={(v) => set('content_en', v)} rows={14} maxLength={50000} disabled={locked} />
        </Bilingual>
        <div className="grid gap-5 md:grid-cols-3">
          <SelectField label={t.editor.category} value={form.category} onChange={(v) => set('category', v)} disabled={locked} options={ARTICLE_CATEGORIES.map((c) => ({ value: c, label: dict.taxonomy.articleCategories[c] }))} />
          <FormField label={t.editor.tags} value={form.tags} onChange={(e) => set('tags', e.target.value)} disabled={locked} hint={t.editor.tagsHint} error={errors.tags} />
          <FormField label={t.editor.slug} value={form.slug} onChange={(e) => set('slug', e.target.value.toLowerCase())} disabled={locked} hint={t.editor.slugHint} error={errors.slug} />
        </div>
        <ImageField module="news" label={t.editor.cover} value={form.cover_image_url} onChange={(url) => set('cover_image_url', url)} disabled={locked} />
        <div className="grid gap-5 md:grid-cols-2">
          <DateTimeField label={t.news.publishAt} value={form.published_at} onChange={(v) => set('published_at', v)} disabled={locked} hint={t.news.publishAtHint} />
          <div className="pt-7">
            <CheckboxField label={t.editor.featured} checked={form.is_featured} onChange={(v) => set('is_featured', v)} disabled={locked} />
          </div>
        </div>
      </EditorCard>

      <EditorCard title={t.news.workflowTitle} hint={t.news.workflowHint}>
        <QualityPanel issues={issues} />
        {canApprove && issues.length && status !== 'published' ? <CheckboxField label={t.editor.forcePublish} checked={force} onChange={setForce} /> : null}
        {canEdit ? (
          <div className="flex flex-wrap gap-2">
            {!locked ? (
              <button type="submit" className={primaryButtonClass} disabled={busy}>
                <Save size={16} aria-hidden="true" />
                {busy ? t.editor.saving : t.editor.save}
              </button>
            ) : null}
            {initial && status === 'draft' ? (
              <button type="button" className={secondaryButtonClass} disabled={busy} onClick={() => run('submit')}>
                {t.news.submit}
              </button>
            ) : null}
            {initial && canApprove && status !== 'published' ? (
              <button type="button" className={secondaryButtonClass} disabled={busy || (issues.length > 0 && !force)} onClick={() => run('publish')}>
                {t.news.publish}
              </button>
            ) : null}
            {initial && canApprove && status === 'pending_review' ? (
              <button type="button" className={secondaryButtonClass} disabled={busy} onClick={() => run('reject')}>
                {t.news.reject}
              </button>
            ) : null}
            {initial && canApprove && (status === 'published' || status === 'archived') ? (
              <button type="button" className={secondaryButtonClass} disabled={busy} onClick={() => run('unpublish')}>
                {t.news.unpublish}
              </button>
            ) : null}
            {initial && canApprove && status === 'published' ? (
              <button type="button" className={secondaryButtonClass} disabled={busy} onClick={() => run('archive')}>
                {t.news.archive}
              </button>
            ) : null}
            {initial ? (
              <button type="button" className={dangerButtonClass} disabled={busy} onClick={() => run('trash')}>
                <Trash2 size={14} aria-hidden="true" />
                {t.editor.moveToTrash}
              </button>
            ) : null}
          </div>
        ) : null}
      </EditorCard>
    </form>
  );
}
