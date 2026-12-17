'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ExternalLink, FileUp, Mail, Plus, Save, Trash2 } from 'lucide-react';
import FormField from '@/app/components/ui/FormField';
import Notice from '@/app/components/ui/Notice';
import { dangerButtonClass, labelClass, primaryButtonClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useToast } from '@/app/context/ToastContext';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { authFetch } from '@/lib/auth-fetch';
import {
  CONTACT_STATUSES,
  COMMITTEE_SOCIAL_KEYS,
  CONTACT_TOPICS,
  DOCUMENT_CATEGORIES,
  EMAIL_RE,
  emptyCommitteeSocials,
  PHONE_RE,
  FAQ_CATEGORIES,
  isSafeLinkUrl,
  type ContactMessage,
  type ContactStatus,
  type ContentKey,
  type ContentTabModule,
  type ContentValues,
  type DocumentCategory,
  type FaqCategory,
  type FaqItem,
  type PublicDocument,
} from '@/lib/content';
import { fmt } from '@/lib/format';
import { isValidIban } from '@/lib/spayd';
import type { AdminAccess } from '../AdminShell';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { ADMIN_OVERVIEW_QUERY_KEY } from './DashboardTab';
import { Bilingual, CheckboxField, EditorCard, ImageField, SelectField, StatusPill, TextArea, newItemId } from './editor';
import { BannerSection } from './SettingsTab';
import { LoadError, Loading, formatDateTime } from './shared';

type Section = 'documents' | 'faq' | 'links' | 'messages' | 'about' | 'support' | 'clubroom' | 'contacts' | 'banner';

/** Která sekce patří ke kterému modulu (oprávnění). Banner patří k nastavení webu. */
const SECTION_MODULE: Record<Section, ContentTabModule | 'settings'> = {
  documents: 'documents',
  faq: 'faq',
  links: 'links',
  messages: 'contact',
  about: 'about',
  support: 'about',
  clubroom: 'clubroom',
  contacts: 'contact',
  banner: 'settings',
};
const SECTIONS = Object.keys(SECTION_MODULE) as Section[];

/** Obsah & zprávy: dokumenty, FAQ, /links, texty stránek, zprávy z kontaktního formuláře a urgentní banner. */
export default function ContentTab({ access }: { access: AdminAccess }) {
  const t = useDictionary().admin.content;
  const sections = SECTIONS.filter((s) => access[SECTION_MODULE[s]]);
  const [active, setActive] = useState<Section>(sections[0] ?? 'documents');
  const editable = (s: Section) => access[SECTION_MODULE[s]] === 'edit';

  return (
    <div className="space-y-6">
      <nav aria-label={t.sectionsLabel} className="flex flex-wrap gap-2">
        {sections.map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={active === s}
            onClick={() => setActive(s)}
            className={`rounded-xl border-2 px-3 py-2 text-[11px] font-black uppercase tracking-[0.1em] transition focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 ${
              active === s
                ? 'border-green-600 bg-green-600 text-white dark:border-green-500 dark:bg-green-500 dark:text-black'
                : 'border-black bg-white text-black hover:border-green-600 hover:text-green-700 dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500 dark:hover:text-green-400'
            }`}
          >
            {t.sections[s]}
          </button>
        ))}
      </nav>
      {SECTION_MODULE[active] !== 'settings' ? <ModuleHiddenNotice module={SECTION_MODULE[active] as ContentTabModule} /> : null}
      {active === 'documents' ? <DocumentsSection canEdit={editable('documents')} /> : null}
      {active === 'faq' ? <FaqSection canEdit={editable('faq')} /> : null}
      {active === 'messages' ? <MessagesSection canEdit={editable('messages')} /> : null}
      {active === 'banner' ? <BannerSection /> : null}
      {(['links', 'about', 'support', 'clubroom', 'contacts'] as const).includes(active as never) ? <PagesSection section={active as PageSection} /> : null}
    </div>
  );
}

/** Upozornění, že modul je skrytý (CUST-001), aby admin nečekal obsah na webu. Data z /api/site/modules. */
function ModuleHiddenNotice({ module }: { module: ContentTabModule }) {
  const t = useDictionary().admin.content;
  const query = useQuery<{ modules: string[] }>({
    queryKey: ['site-modules', 'admin-check'],
    queryFn: async () => (await fetch('/api/site/modules', { cache: 'no-store' })).json(),
    staleTime: 30_000,
  });
  if (!query.data || query.data.modules.includes(module)) return null;
  return <Notice tone="info">{t.moduleHidden}</Notice>;
}

function useCrud<T>(path: string, key: readonly unknown[]) {
  const t = useDictionary().admin;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, method, body }: { id?: string; method: 'POST' | 'PATCH' | 'DELETE'; body?: unknown }) =>
      authFetch<{ item?: T }>(id ? `${path}/${id}` : path, { method, body: body === undefined ? undefined : JSON.stringify(body) }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: key });
      void queryClient.invalidateQueries({ queryKey: ADMIN_OVERVIEW_QUERY_KEY });
      showToast(t.editor.saved, 'success');
    },
    onError: (error) => showToast(errorMessage(error), 'error'),
  });
}

// ---------------------------------------------------------------------------
// Dokumenty (WEB-012)
// ---------------------------------------------------------------------------
type DocForm = Omit<PublicDocument, 'id' | 'year' | 'position'> & { year: string; position: string };
const emptyDoc: DocForm = { title_cs: '', title_en: '', description_cs: '', description_en: '', category: 'statutes', file_url: '', year: '', position: '0', is_published: true };

function DocumentsSection({ canEdit }: { canEdit: boolean }) {
  const dict = useDictionary();
  const t = dict.admin;
  const errorMessage = useAdminErrorMessage();
  const key = ['admin', 'content', 'documents'] as const;
  const query = useQuery({ queryKey: key, queryFn: () => authFetch<{ items: PublicDocument[] }>('/api/admin/content/documents') });
  const crud = useCrud<PublicDocument>('/api/admin/content/documents', key);
  const [editing, setEditing] = useState<{ id: string | null; form: DocForm } | null>(null);

  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;

  if (editing) {
    return (
      <DocumentEditor
        initial={editing.form}
        busy={crud.isPending}
        canEdit={canEdit}
        onCancel={() => setEditing(null)}
        onSave={(body) => crud.mutate({ id: editing.id ?? undefined, method: editing.id ? 'PATCH' : 'POST', body }, { onSuccess: () => setEditing(null) })}
      />
    );
  }

  return (
    <EditorCard
      title={t.content.sections.documents}
      actions={
        canEdit ? (
          <button type="button" className={smallButtonClass} onClick={() => setEditing({ id: null, form: emptyDoc })}>
            <Plus size={14} aria-hidden="true" />
            {t.content.documents.new}
          </button>
        ) : null
      }
    >
      {query.data.items.length === 0 ? (
        <p className="text-sm font-medium text-stone-500 dark:text-stone-400">{t.editor.emptyList}</p>
      ) : (
        <ul className="space-y-3">
          {query.data.items.map((d) => (
            <li key={d.id} className="flex flex-col gap-3 rounded-2xl border-2 border-black p-4 sm:flex-row sm:items-center sm:justify-between dark:border-white">
              <div>
                <p className="font-bold text-black dark:text-white">{d.title_cs}</p>
                <p className="text-xs font-medium text-stone-500 dark:text-stone-400">
                  {dict.taxonomy.documentCategories[d.category]}
                  {d.year ? ` · ${d.year}` : ''} · {d.is_published ? t.editor.published : '—'}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <a href={d.file_url} target="_blank" rel="noopener noreferrer" className={smallButtonClass}>
                  <ExternalLink size={14} aria-hidden="true" />
                  {t.content.documents.open}
                </a>
                <button
                  type="button"
                  className={smallButtonClass}
                  onClick={() =>
                    setEditing({ id: d.id, form: { ...d, year: d.year ? String(d.year) : '', position: String(d.position) } })
                  }
                >
                  {canEdit ? t.editor.edit : t.editor.preview}
                </button>
                {canEdit ? (
                  <button
                    type="button"
                    className={dangerButtonClass}
                    disabled={crud.isPending}
                    onClick={() => {
                      if (window.confirm(t.editor.confirmDelete)) crud.mutate({ id: d.id, method: 'DELETE' });
                    }}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                    {t.editor.delete}
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </EditorCard>
  );
}

function DocumentEditor({ initial, busy, canEdit, onCancel, onSave }: { initial: DocForm; busy: boolean; canEdit: boolean; onCancel: () => void; onSave: (body: unknown) => void }) {
  const dict = useDictionary();
  const t = dict.admin;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const [form, setForm] = useState<DocForm>(initial);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const set = <K extends keyof DocForm>(k: K, v: DocForm[K]) => setForm((f) => ({ ...f, [k]: v }));

  const upload = async (file: File) => {
    setUploading(true);
    try {
      const body = new FormData();
      body.set('file', file);
      const res = await authFetch<{ url: string }>('/api/admin/uploads?module=documents', { method: 'POST', body });
      set('file_url', res.url);
    } catch (e) {
      showToast(errorMessage(e), 'error');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const year = form.year.trim() ? Number(form.year) : null;
    if (!form.title_cs.trim() || !/^https:\/\/\S+$/.test(form.file_url.trim()) || (year !== null && !(Number.isInteger(year) && year >= 1990 && year <= 2100))) {
      setError(t.errors.invalid_input);
      return;
    }
    setError(null);
    onSave({
      title_cs: form.title_cs.trim(),
      title_en: form.title_en.trim(),
      description_cs: form.description_cs.trim(),
      description_en: form.description_en.trim(),
      category: form.category,
      file_url: form.file_url.trim(),
      year,
      position: Math.max(0, Math.min(10000, Number(form.position) || 0)),
      is_published: form.is_published,
    });
  };

  return (
    <form onSubmit={submit} className="space-y-6">
      <EditorCard title={t.content.sections.documents}>
        {error ? <Notice tone="error">{error}</Notice> : null}
        <Bilingual>
          <FormField label={t.editor.title} value={form.title_cs} maxLength={200} required disabled={!canEdit} onChange={(e) => set('title_cs', e.target.value)} />
          <FormField label={t.editor.title} value={form.title_en} maxLength={200} disabled={!canEdit} onChange={(e) => set('title_en', e.target.value)} hint={t.editor.englishHint} />
        </Bilingual>
        <Bilingual>
          <TextArea label={t.content.documents.description} value={form.description_cs} maxLength={1000} rows={3} disabled={!canEdit} onChange={(v) => set('description_cs', v)} />
          <TextArea label={t.content.documents.description} value={form.description_en} maxLength={1000} rows={3} disabled={!canEdit} onChange={(v) => set('description_en', v)} />
        </Bilingual>
        <div className="grid gap-5 md:grid-cols-3">
          <SelectField<DocumentCategory> label={t.editor.category} value={form.category} disabled={!canEdit} onChange={(v) => set('category', v)} options={DOCUMENT_CATEGORIES.map((c) => ({ value: c, label: dict.taxonomy.documentCategories[c] }))} />
          <FormField label={t.content.documents.year} type="number" min={1990} max={2100} value={form.year} disabled={!canEdit} onChange={(e) => set('year', e.target.value)} />
          <FormField label={t.editor.position} type="number" min={0} value={form.position} disabled={!canEdit} onChange={(e) => set('position', e.target.value)} />
        </div>
        <fieldset className="space-y-3 rounded-2xl border-2 border-black p-5 dark:border-white">
          <legend className="px-2 text-xs font-black uppercase tracking-[0.12em] text-black dark:text-white">{t.content.documents.file}</legend>
          <input ref={fileRef} type="file" accept="application/pdf" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
          {canEdit ? (
            <button type="button" className={smallButtonClass} disabled={uploading} onClick={() => fileRef.current?.click()}>
              <FileUp size={14} aria-hidden="true" />
              {uploading ? t.editor.uploading : t.content.documents.uploadPdf}
            </button>
          ) : null}
          <p className="text-xs font-medium text-stone-500 dark:text-stone-400">{t.content.documents.uploadHint}</p>
          <FormField label={t.content.documents.fileUrl} type="url" value={form.file_url} disabled={!canEdit} onChange={(e) => set('file_url', e.target.value)} />
        </fieldset>
        <CheckboxField label={t.editor.published} checked={form.is_published} disabled={!canEdit} onChange={(v) => set('is_published', v)} />
        <FormButtons busy={busy} canEdit={canEdit} onCancel={onCancel} />
      </EditorCard>
    </form>
  );
}

function FormButtons({ busy, canEdit, onCancel }: { busy: boolean; canEdit: boolean; onCancel: () => void }) {
  const t = useDictionary().admin.editor;
  return (
    <div className="flex flex-wrap gap-2">
      {canEdit ? (
        <button type="submit" className={primaryButtonClass} disabled={busy}>
          <Save size={16} aria-hidden="true" />
          {busy ? t.saving : t.save}
        </button>
      ) : null}
      <button type="button" className={smallButtonClass} onClick={onCancel}>
        {t.cancel}
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// FAQ (WEB-019)
// ---------------------------------------------------------------------------
type FaqForm = Omit<FaqItem, 'id' | 'position'> & { position: string };
const emptyFaq: FaqForm = { category: 'general', question_cs: '', question_en: '', answer_cs: '', answer_en: '', position: '0', is_published: true };

function FaqSection({ canEdit }: { canEdit: boolean }) {
  const dict = useDictionary();
  const t = dict.admin;
  const errorMessage = useAdminErrorMessage();
  const key = ['admin', 'content', 'faq'] as const;
  const query = useQuery({ queryKey: key, queryFn: () => authFetch<{ items: FaqItem[] }>('/api/admin/content/faq') });
  const crud = useCrud<FaqItem>('/api/admin/content/faq', key);
  const [editing, setEditing] = useState<{ id: string | null; form: FaqForm } | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;

  if (editing) {
    const f = editing.form;
    const set = <K extends keyof FaqForm>(k: K, v: FaqForm[K]) => setEditing((e) => (e ? { ...e, form: { ...e.form, [k]: v } } : e));
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!f.question_cs.trim() || !f.answer_cs.trim()) {
            setError(t.errors.invalid_input);
            return;
          }
          setError(null);
          crud.mutate(
            {
              id: editing.id ?? undefined,
              method: editing.id ? 'PATCH' : 'POST',
              body: { ...f, question_cs: f.question_cs.trim(), question_en: f.question_en.trim(), answer_cs: f.answer_cs.trim(), answer_en: f.answer_en.trim(), position: Math.max(0, Number(f.position) || 0) },
            },
            { onSuccess: () => setEditing(null) },
          );
        }}
      >
        <EditorCard title={t.content.sections.faq}>
          {error ? <Notice tone="error">{error}</Notice> : null}
          <div className="grid gap-5 md:grid-cols-2">
            <SelectField<FaqCategory> label={t.editor.category} value={f.category} disabled={!canEdit} onChange={(v) => set('category', v)} options={FAQ_CATEGORIES.map((c) => ({ value: c, label: dict.taxonomy.faqCategories[c] }))} />
            <FormField label={t.editor.position} type="number" min={0} value={f.position} disabled={!canEdit} onChange={(e) => set('position', e.target.value)} />
          </div>
          <Bilingual>
            <FormField label={t.content.faq.question} value={f.question_cs} maxLength={300} required disabled={!canEdit} onChange={(e) => set('question_cs', e.target.value)} />
            <FormField label={t.content.faq.question} value={f.question_en} maxLength={300} disabled={!canEdit} onChange={(e) => set('question_en', e.target.value)} hint={t.editor.englishHint} />
          </Bilingual>
          <Bilingual>
            <TextArea label={t.content.faq.answer} value={f.answer_cs} maxLength={5000} rows={6} required disabled={!canEdit} onChange={(v) => set('answer_cs', v)} hint={t.editor.contentHint} />
            <TextArea label={t.content.faq.answer} value={f.answer_en} maxLength={5000} rows={6} disabled={!canEdit} onChange={(v) => set('answer_en', v)} />
          </Bilingual>
          <CheckboxField label={t.editor.published} checked={f.is_published} disabled={!canEdit} onChange={(v) => set('is_published', v)} />
          <FormButtons busy={crud.isPending} canEdit={canEdit} onCancel={() => setEditing(null)} />
        </EditorCard>
      </form>
    );
  }

  return (
    <EditorCard
      title={t.content.sections.faq}
      actions={
        canEdit ? (
          <button type="button" className={smallButtonClass} onClick={() => setEditing({ id: null, form: emptyFaq })}>
            <Plus size={14} aria-hidden="true" />
            {t.content.faq.new}
          </button>
        ) : null
      }
    >
      {query.data.items.length === 0 ? (
        <p className="text-sm font-medium text-stone-500 dark:text-stone-400">{t.editor.emptyList}</p>
      ) : (
        <ul className="space-y-3">
          {query.data.items.map((q) => (
            <li key={q.id} className="flex flex-col gap-3 rounded-2xl border-2 border-black p-4 sm:flex-row sm:items-center sm:justify-between dark:border-white">
              <div>
                <p className="font-bold text-black dark:text-white">{q.question_cs}</p>
                <p className="text-xs font-medium text-stone-500 dark:text-stone-400">
                  {dict.taxonomy.faqCategories[q.category]} · {q.is_published ? t.editor.published : '—'}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={smallButtonClass} onClick={() => setEditing({ id: q.id, form: { ...q, position: String(q.position) } })}>
                  {canEdit ? t.editor.edit : t.editor.preview}
                </button>
                {canEdit ? (
                  <button
                    type="button"
                    className={dangerButtonClass}
                    disabled={crud.isPending}
                    onClick={() => {
                      if (window.confirm(t.editor.confirmDelete)) crud.mutate({ id: q.id, method: 'DELETE' });
                    }}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                    {t.editor.delete}
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </EditorCard>
  );
}

// ---------------------------------------------------------------------------
// Zprávy z kontaktního formuláře (WEB-026)
// ---------------------------------------------------------------------------
function MessagesSection({ canEdit }: { canEdit: boolean }) {
  const dict = useDictionary();
  const lang = useLang();
  const t = dict.admin;
  const errorMessage = useAdminErrorMessage();
  const key = ['admin', 'content', 'messages'] as const;
  const query = useQuery({ queryKey: key, queryFn: () => authFetch<{ items: ContactMessage[] }>('/api/admin/content/messages') });
  const crud = useCrud<ContactMessage>('/api/admin/content/messages', key);
  const [status, setStatus] = useState<ContactStatus | ''>('new');
  const items = useMemo(() => (query.data?.items ?? []).filter((m) => !status || m.status === status), [query.data, status]);

  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;

  return (
    <EditorCard title={t.content.sections.messages} hint={t.content.messages.gdprHint}>
      <div className="max-w-xs">
        <SelectField
          label={t.content.messages.statusFilter}
          value={status}
          onChange={setStatus}
          options={[{ value: '' as const, label: t.content.messages.all }, ...CONTACT_STATUSES.map((s) => ({ value: s, label: t.content.messages.statuses[s] }))]}
        />
      </div>
      {items.length === 0 ? (
        <p className="text-sm font-medium text-stone-500 dark:text-stone-400">{t.content.messages.empty}</p>
      ) : (
        <ul className="space-y-4">
          {items.map((m) => (
            <li key={m.id} className="space-y-3 rounded-2xl border-2 border-black p-5 dark:border-white">
              <div className="flex flex-wrap items-center gap-2">
                <StatusPill tone={m.status === 'new' ? 'amber' : m.status === 'resolved' ? 'green' : 'neutral'}>{t.content.messages.statuses[m.status]}</StatusPill>
                <StatusPill>{dict.taxonomy.contactTopics[m.topic]}</StatusPill>
                <span className="text-xs font-medium text-stone-500 dark:text-stone-400">{fmt(t.content.messages.received, { date: formatDateTime(m.created_at, lang) })}</span>
              </div>
              <p className="text-sm font-bold text-black dark:text-white">
                {t.content.messages.from}: {m.name} &lt;{m.email}&gt;
              </p>
              <p className="whitespace-pre-line text-sm font-medium text-stone-700 dark:text-stone-300">{m.message}</p>
              <p className="text-xs font-medium text-stone-500 dark:text-stone-400">{fmt(t.content.messages.expires, { date: formatDateTime(m.expires_at, lang) })}</p>
              <div className="flex flex-wrap items-end gap-2">
                <a href={`mailto:${m.email}`} className={smallButtonClass}>
                  <Mail size={14} aria-hidden="true" />
                  {t.content.messages.reply}
                </a>
                {canEdit ? (
                  <>
                    {CONTACT_STATUSES.filter((s) => s !== m.status).map((s) => (
                      <button key={s} type="button" className={smallButtonClass} disabled={crud.isPending} onClick={() => crud.mutate({ id: m.id, method: 'PATCH', body: { status: s } })}>
                        {t.content.messages.statuses[s]}
                      </button>
                    ))}
                    <button
                      type="button"
                      className={dangerButtonClass}
                      disabled={crud.isPending}
                      onClick={() => {
                        if (window.confirm(t.editor.confirmDelete)) crud.mutate({ id: m.id, method: 'DELETE' });
                      }}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                      {t.editor.delete}
                    </button>
                  </>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </EditorCard>
  );
}

// ---------------------------------------------------------------------------
// Texty stránek (site_settings content.*): O spolku, podpora, klubovna, /links, kontakty a směrování
// ---------------------------------------------------------------------------
type PageSection = 'links' | 'about' | 'support' | 'clubroom' | 'contacts';
type PagesResponse = { values: Partial<ContentValues>; editable: ContentKey[] };
const PAGES_KEY = ['admin', 'content', 'pages'] as const;

function usePageSave() {
  const t = useDictionary().admin;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ key, value }: { key: ContentKey; value: unknown }) => authFetch('/api/admin/content/pages', { method: 'PATCH', body: JSON.stringify({ key, value }) }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: PAGES_KEY });
      showToast(t.editor.saved, 'success');
    },
    onError: (error) => showToast(errorMessage(error), 'error'),
  });
}

function PagesSection({ section }: { section: PageSection }) {
  const errorMessage = useAdminErrorMessage();
  const query = useQuery({ queryKey: PAGES_KEY, queryFn: () => authFetch<PagesResponse>('/api/admin/content/pages') });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  const { values, editable } = query.data;
  const can = (k: ContentKey) => editable.includes(k);
  if (section === 'links' && values.links) return <LinksEditor initial={values.links} canEdit={can('links')} />;
  if (section === 'about' && values.about) return <AboutEditor initial={values.about} canEdit={can('about')} />;
  if (section === 'support' && values.support) return <SupportEditor initial={values.support} canEdit={can('support')} />;
  if (section === 'clubroom' && values.clubroom) return <ClubroomEditor initial={values.clubroom} canEdit={can('clubroom')} />;
  if (section === 'contacts' && values.contacts && values.routing)
    return <ContactsEditor contacts={values.contacts} routing={values.routing} canEdit={can('contacts')} />;
  return <Loading />;
}

/** Posun položky v seznamu nahoru/dolů. */
function move<T>(list: T[], index: number, delta: number): T[] {
  const next = [...list];
  const target = index + delta;
  if (target < 0 || target >= next.length) return list;
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

function ItemControls({ index, length, onMove, onRemove, disabled }: { index: number; length: number; onMove: (delta: number) => void; onRemove: () => void; disabled: boolean }) {
  const t = useDictionary().admin.editor;
  if (disabled) return null;
  return (
    <div className="flex gap-2">
      <button type="button" className={smallButtonClass} aria-label={t.moveUp} disabled={index === 0} onClick={() => onMove(-1)}>
        <ArrowUp size={14} aria-hidden="true" />
      </button>
      <button type="button" className={smallButtonClass} aria-label={t.moveDown} disabled={index === length - 1} onClick={() => onMove(1)}>
        <ArrowDown size={14} aria-hidden="true" />
      </button>
      <button type="button" className={dangerButtonClass} onClick={onRemove}>
        <Trash2 size={14} aria-hidden="true" />
        {t.remove}
      </button>
    </div>
  );
}

function SaveBar({ busy, canEdit, error }: { busy: boolean; canEdit: boolean; error?: string | null }) {
  const t = useDictionary().admin.editor;
  return (
    <div className="space-y-3">
      {error ? <Notice tone="error">{error}</Notice> : null}
      {canEdit ? (
        <button type="submit" className={primaryButtonClass} disabled={busy}>
          <Save size={16} aria-hidden="true" />
          {busy ? t.saving : t.save}
        </button>
      ) : (
        <Notice tone="info">{t.readOnly}</Notice>
      )}
    </div>
  );
}

function LinksEditor({ initial, canEdit }: { initial: ContentValues['links']; canEdit: boolean }) {
  const t = useDictionary().admin;
  const save = usePageSave();
  const [v, setV] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setV(initial), [initial]);
  const setItem = (i: number, patch: Partial<ContentValues['links']['items'][number]>) => setV((s) => ({ ...s, items: s.items.map((x, j) => (j === i ? { ...x, ...patch } : x)) }));

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (v.items.some((i) => !i.label_cs.trim() || !isSafeLinkUrl(i.url.trim()))) {
          setError(t.content.links.invalidUrl);
          return;
        }
        setError(null);
        save.mutate({ key: 'links', value: { ...v, items: v.items.map((i) => ({ ...i, url: i.url.trim(), label_cs: i.label_cs.trim(), label_en: i.label_en.trim() })) } });
      }}
    >
      <EditorCard title={t.content.sections.links}>
        <Bilingual>
          <FormField label={t.content.links.intro} value={v.intro_cs} maxLength={300} disabled={!canEdit} onChange={(e) => setV({ ...v, intro_cs: e.target.value })} />
          <FormField label={t.content.links.intro} value={v.intro_en} maxLength={300} disabled={!canEdit} onChange={(e) => setV({ ...v, intro_en: e.target.value })} />
        </Bilingual>
        <p className={labelClass}>{t.content.links.items}</p>
        {v.items.map((item, i) => (
          <div key={item.id} className="space-y-3 rounded-2xl border-2 border-black p-4 dark:border-white">
            <div className="grid gap-3 md:grid-cols-3">
              <FormField label={`${t.content.links.label} (CZ)`} value={item.label_cs} maxLength={80} disabled={!canEdit} onChange={(e) => setItem(i, { label_cs: e.target.value })} />
              <FormField label={`${t.content.links.label} (EN)`} value={item.label_en} maxLength={80} disabled={!canEdit} onChange={(e) => setItem(i, { label_en: e.target.value })} />
              <FormField label={t.content.links.url} value={item.url} maxLength={500} disabled={!canEdit} onChange={(e) => setItem(i, { url: e.target.value })} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <CheckboxField label={t.content.links.highlight} checked={item.highlight} disabled={!canEdit} onChange={(highlight) => setItem(i, { highlight })} />
              <ItemControls index={i} length={v.items.length} disabled={!canEdit} onMove={(d) => setV({ ...v, items: move(v.items, i, d) })} onRemove={() => setV({ ...v, items: v.items.filter((_, j) => j !== i) })} />
            </div>
          </div>
        ))}
        {canEdit && v.items.length < 30 ? (
          <button type="button" className={smallButtonClass} onClick={() => setV({ ...v, items: [...v.items, { id: newItemId(), label_cs: '', label_en: '', url: 'https://', highlight: false }] })}>
            <Plus size={14} aria-hidden="true" />
            {t.content.links.add}
          </button>
        ) : null}
        <SaveBar busy={save.isPending} canEdit={canEdit} error={error} />
      </EditorCard>
    </form>
  );
}

function AboutEditor({ initial, canEdit }: { initial: ContentValues['about']; canEdit: boolean }) {
  const t = useDictionary().admin;
  const save = usePageSave();
  const [v, setV] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setV(initial), [initial]);
  const setMember = (i: number, patch: Partial<ContentValues['about']['committee'][number]>) => setV((s) => ({ ...s, committee: s.committee.map((x, j) => (j === i ? { ...x, ...patch } : x)) }));
  const text = (field: 'intro' | 'mission' | 'history', label: string) => (
    <Bilingual>
      <TextArea label={label} value={v[`${field}_cs`]} rows={6} maxLength={10000} disabled={!canEdit} hint={t.editor.contentHint} onChange={(val) => setV({ ...v, [`${field}_cs`]: val })} />
      <TextArea label={label} value={v[`${field}_en`]} rows={6} maxLength={10000} disabled={!canEdit} onChange={(val) => setV({ ...v, [`${field}_en`]: val })} />
    </Bilingual>
  );

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (v.committee.some((m) => !m.name.trim() || (m.email.trim() && !EMAIL_RE.test(m.email.trim())) || (m.phone.trim() && !PHONE_RE.test(m.phone.trim())) || COMMITTEE_SOCIAL_KEYS.some((k) => m.socials[k].trim() && !/^https:\/\//i.test(m.socials[k].trim())))) {
          setError(t.errors.invalid_input);
          return;
        }
        setError(null);
        save.mutate({ key: 'about', value: { ...v, committee: v.committee.map((m) => ({ ...m, name: m.name.trim(), email: m.email.trim(), phone: m.phone.trim(), socials: Object.fromEntries(COMMITTEE_SOCIAL_KEYS.map((k) => [k, m.socials[k].trim()])) as typeof m.socials })) } });
      }}
    >
      <EditorCard title={t.content.sections.about}>
        {text('intro', t.content.about.intro)}
        {text('mission', t.content.about.mission)}
        {text('history', t.content.about.history)}
        <p className={labelClass}>{t.content.about.committee}</p>
        {v.committee.map((m, i) => (
          <div key={m.id} className="space-y-3 rounded-2xl border-2 border-black p-4 dark:border-white">
            <div className="grid gap-3 md:grid-cols-2">
              <FormField label={t.content.about.memberName} value={m.name} maxLength={120} disabled={!canEdit} onChange={(e) => setMember(i, { name: e.target.value })} />
              <FormField label={t.content.about.email} type="email" value={m.email} maxLength={254} disabled={!canEdit} onChange={(e) => setMember(i, { email: e.target.value })} />
              <FormField label={`${t.content.about.role} (CZ)`} value={m.role_cs} maxLength={120} disabled={!canEdit} onChange={(e) => setMember(i, { role_cs: e.target.value })} />
              <FormField label={`${t.content.about.role} (EN)`} value={m.role_en} maxLength={120} disabled={!canEdit} onChange={(e) => setMember(i, { role_en: e.target.value })} />
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <FormField label={t.content.about.phone} type="tel" value={m.phone} maxLength={30} disabled={!canEdit} onChange={(e) => setMember(i, { phone: e.target.value })} />
              {COMMITTEE_SOCIAL_KEYS.map((k) => (
                <FormField key={k} label={t.content.about.social[k]} type="url" placeholder="https://" value={m.socials[k]} maxLength={300} disabled={!canEdit} onChange={(e) => setMember(i, { socials: { ...m.socials, [k]: e.target.value } })} />
              ))}
            </div>
            <ImageField module="about" label={t.content.about.photo} value={m.photo_url} disabled={!canEdit} onChange={(url) => setMember(i, { photo_url: url })} />
            <ItemControls index={i} length={v.committee.length} disabled={!canEdit} onMove={(d) => setV({ ...v, committee: move(v.committee, i, d) })} onRemove={() => setV({ ...v, committee: v.committee.filter((_, j) => j !== i) })} />
          </div>
        ))}
        {canEdit && v.committee.length < 30 ? (
          <button type="button" className={smallButtonClass} onClick={() => setV({ ...v, committee: [...v.committee, { id: newItemId(), name: '', role_cs: '', role_en: '', email: '', phone: '', socials: emptyCommitteeSocials(), photo_url: null }] })}>
            <Plus size={14} aria-hidden="true" />
            {t.content.about.addMember}
          </button>
        ) : null}
        <SaveBar busy={save.isPending} canEdit={canEdit} error={error} />
      </EditorCard>
    </form>
  );
}

function SupportEditor({ initial, canEdit }: { initial: ContentValues['support']; canEdit: boolean }) {
  const t = useDictionary().admin;
  const save = usePageSave();
  const [v, setV] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setV(initial), [initial]);
  const ibanInvalid = !!v.iban.trim() && !isValidIban(v.iban);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const iban = v.iban.replace(/\s+/g, '').toUpperCase();
        if ((iban && !isValidIban(iban)) || (v.show_qr && !iban) || (v.transparent_url && !/^https:\/\/\S+$/.test(v.transparent_url.trim()))) {
          setError(t.errors.invalid_input);
          return;
        }
        setError(null);
        save.mutate({ key: 'support', value: { ...v, iban, account_number: v.account_number.trim(), transparent_url: v.transparent_url.trim() } });
      }}
    >
      <EditorCard title={t.content.sections.support}>
        <CheckboxField label={t.content.support.enabled} checked={v.enabled} disabled={!canEdit} onChange={(enabled) => setV({ ...v, enabled })} />
        <div className="grid gap-5 md:grid-cols-2">
          <FormField label={t.content.support.accountNumber} value={v.account_number} maxLength={40} disabled={!canEdit} onChange={(e) => setV({ ...v, account_number: e.target.value })} />
          <FormField label={t.content.support.iban} value={v.iban} maxLength={40} disabled={!canEdit} onChange={(e) => setV({ ...v, iban: e.target.value })} error={ibanInvalid ? t.content.support.invalidIban : null} />
        </div>
        <FormField label={t.content.support.transparentUrl} type="url" value={v.transparent_url} maxLength={500} disabled={!canEdit} onChange={(e) => setV({ ...v, transparent_url: e.target.value })} />
        <Bilingual>
          <TextArea label={t.content.support.note} value={v.note_cs} rows={3} maxLength={1000} disabled={!canEdit} onChange={(note_cs) => setV({ ...v, note_cs })} />
          <TextArea label={t.content.support.note} value={v.note_en} rows={3} maxLength={1000} disabled={!canEdit} onChange={(note_en) => setV({ ...v, note_en })} />
        </Bilingual>
        <CheckboxField label={t.content.support.showQr} checked={v.show_qr} disabled={!canEdit} onChange={(show_qr) => setV({ ...v, show_qr })} />
        <SaveBar busy={save.isPending} canEdit={canEdit} error={error} />
      </EditorCard>
    </form>
  );
}

function ClubroomEditor({ initial, canEdit }: { initial: ContentValues['clubroom']; canEdit: boolean }) {
  const t = useDictionary().admin;
  const save = usePageSave();
  const [v, setV] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setV(initial), [initial]);
  const setRoom = (i: number, patch: Partial<ContentValues['clubroom']['rooms'][number]>) => setV((s) => ({ ...s, rooms: s.rooms.map((x, j) => (j === i ? { ...x, ...patch } : x)) }));

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (v.rooms.some((r) => !r.code.trim())) {
          setError(t.errors.invalid_input);
          return;
        }
        setError(null);
        save.mutate({ key: 'clubroom', value: v });
      }}
    >
      <EditorCard title={t.content.sections.clubroom}>
        <Bilingual>
          <TextArea label={t.content.clubroom.intro} value={v.intro_cs} rows={4} maxLength={10000} disabled={!canEdit} hint={t.editor.contentHint} onChange={(intro_cs) => setV({ ...v, intro_cs })} />
          <TextArea label={t.content.clubroom.intro} value={v.intro_en} rows={4} maxLength={10000} disabled={!canEdit} onChange={(intro_en) => setV({ ...v, intro_en })} />
        </Bilingual>
        <Bilingual>
          <TextArea label={t.content.clubroom.rules} value={v.rules_cs} rows={12} maxLength={10000} disabled={!canEdit} onChange={(rules_cs) => setV({ ...v, rules_cs })} />
          <TextArea label={t.content.clubroom.rules} value={v.rules_en} rows={12} maxLength={10000} disabled={!canEdit} onChange={(rules_en) => setV({ ...v, rules_en })} />
        </Bilingual>
        <p className={labelClass}>{t.content.clubroom.rooms}</p>
        {v.rooms.map((r, i) => (
          <div key={r.id} className="space-y-3 rounded-2xl border-2 border-black p-4 dark:border-white">
            <FormField label={t.content.clubroom.code} value={r.code} maxLength={40} disabled={!canEdit} onChange={(e) => setRoom(i, { code: e.target.value })} />
            <Bilingual>
              <FormField label={t.content.clubroom.location} value={r.location_cs} maxLength={300} disabled={!canEdit} onChange={(e) => setRoom(i, { location_cs: e.target.value })} />
              <FormField label={t.content.clubroom.location} value={r.location_en} maxLength={300} disabled={!canEdit} onChange={(e) => setRoom(i, { location_en: e.target.value })} />
            </Bilingual>
            <Bilingual>
              <FormField label={t.content.clubroom.hours} value={r.hours_cs} maxLength={300} disabled={!canEdit} onChange={(e) => setRoom(i, { hours_cs: e.target.value })} />
              <FormField label={t.content.clubroom.hours} value={r.hours_en} maxLength={300} disabled={!canEdit} onChange={(e) => setRoom(i, { hours_en: e.target.value })} />
            </Bilingual>
            <ItemControls index={i} length={v.rooms.length} disabled={!canEdit} onMove={(d) => setV({ ...v, rooms: move(v.rooms, i, d) })} onRemove={() => setV({ ...v, rooms: v.rooms.filter((_, j) => j !== i) })} />
          </div>
        ))}
        {canEdit && v.rooms.length < 10 ? (
          <button type="button" className={smallButtonClass} onClick={() => setV({ ...v, rooms: [...v.rooms, { id: newItemId(), code: '', location_cs: '', location_en: '', hours_cs: '', hours_en: '' }] })}>
            <Plus size={14} aria-hidden="true" />
            {t.content.clubroom.addRoom}
          </button>
        ) : null}
        <SaveBar busy={save.isPending} canEdit={canEdit} error={error} />
      </EditorCard>
    </form>
  );
}

function ContactsEditor({ contacts, routing, canEdit }: { contacts: ContentValues['contacts']; routing: ContentValues['routing']; canEdit: boolean }) {
  const dict = useDictionary();
  const t = dict.admin;
  const save = usePageSave();
  const [items, setItems] = useState(contacts.items);
  const [routes, setRoutes] = useState<Record<string, string>>(() => Object.fromEntries(CONTACT_TOPICS.map((k) => [k, routing[k].join('\n')])));
  const [error, setError] = useState<string | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  useEffect(() => setItems(contacts.items), [contacts]);
  useEffect(() => setRoutes(Object.fromEntries(CONTACT_TOPICS.map((k) => [k, routing[k].join('\n')]))), [routing]);
  const setItem = (i: number, patch: Partial<ContentValues['contacts']['items'][number]>) => setItems((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  return (
    <div className="space-y-6">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (items.some((c) => !c.topic_cs.trim() || !EMAIL_RE.test(c.email.trim()))) {
            setError(t.errors.invalid_input);
            return;
          }
          setError(null);
          save.mutate({ key: 'contacts', value: { items: items.map((c) => ({ ...c, email: c.email.trim(), name: c.name.trim(), topic_cs: c.topic_cs.trim(), topic_en: c.topic_en.trim() })) } });
        }}
      >
        <EditorCard title={t.content.contacts.agendaTitle} hint={t.content.contacts.agendaHint}>
          {items.map((c, i) => (
            <div key={c.id} className="space-y-3 rounded-2xl border-2 border-black p-4 dark:border-white">
              <Bilingual>
                <FormField label={t.content.contacts.topicLabel} value={c.topic_cs} maxLength={200} disabled={!canEdit} onChange={(e) => setItem(i, { topic_cs: e.target.value })} />
                <FormField label={t.content.contacts.topicLabel} value={c.topic_en} maxLength={200} disabled={!canEdit} onChange={(e) => setItem(i, { topic_en: e.target.value })} />
              </Bilingual>
              <div className="grid gap-3 md:grid-cols-2">
                <FormField label={t.content.contacts.name} value={c.name} maxLength={120} disabled={!canEdit} onChange={(e) => setItem(i, { name: e.target.value })} />
                <FormField label={t.content.contacts.email} type="email" value={c.email} maxLength={254} disabled={!canEdit} onChange={(e) => setItem(i, { email: e.target.value })} />
              </div>
              <ItemControls index={i} length={items.length} disabled={!canEdit} onMove={(d) => setItems(move(items, i, d))} onRemove={() => setItems(items.filter((_, j) => j !== i))} />
            </div>
          ))}
          {canEdit && items.length < 30 ? (
            <button type="button" className={smallButtonClass} onClick={() => setItems([...items, { id: newItemId(), topic_cs: '', topic_en: '', name: '', email: '' }])}>
              <Plus size={14} aria-hidden="true" />
              {t.content.contacts.add}
            </button>
          ) : null}
          <SaveBar busy={save.isPending} canEdit={canEdit} error={error} />
        </EditorCard>
      </form>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          const value: Record<string, string[]> = {};
          for (const topic of CONTACT_TOPICS) {
            const list = [...new Set(routes[topic].split(/[\n,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean))];
            if (list.length > 5 || list.some((m) => !EMAIL_RE.test(m))) {
              setRouteError(t.errors.invalid_input);
              return;
            }
            value[topic] = list;
          }
          setRouteError(null);
          save.mutate({ key: 'routing', value });
        }}
      >
        <EditorCard title={t.content.contacts.routingTitle} hint={t.content.contacts.routingHint}>
          <div className="grid gap-5 md:grid-cols-2">
            {CONTACT_TOPICS.map((topic) => (
              <TextArea
                key={topic}
                label={`${dict.taxonomy.contactTopics[topic]} – ${t.content.contacts.routingEmails}`}
                value={routes[topic]}
                rows={3}
                mono
                disabled={!canEdit}
                onChange={(val) => setRoutes((r) => ({ ...r, [topic]: val }))}
              />
            ))}
          </div>
          <SaveBar busy={save.isPending} canEdit={canEdit} error={routeError} />
        </EditorCard>
      </form>
    </div>
  );
}

