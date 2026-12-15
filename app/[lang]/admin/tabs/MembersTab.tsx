'use client';

import React, { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FilePlus2, FileText, Pencil, Trash2, Upload } from 'lucide-react';
import Notice from '@/app/components/ui/Notice';
import { dangerButtonClass, inputClass, labelClass, primaryButtonClass, secondaryButtonClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authFetch } from '@/lib/auth-fetch';
import { formatDate, pick } from '@/lib/content';
import { fmt } from '@/lib/format';
import { MEMBER_DOCUMENT_CATEGORIES, memberDocumentDownloadPath, type MemberDocument, type MemberDocumentCategory } from '@/lib/members';
import type { AdminAccess } from '../AdminShell';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { Bilingual, EditorCard, SelectField } from './editor';
import { LoadError, Loading, cardClass } from './shared';
import MemberRegistry from './MemberRegistry';
import VotingAdmin from './VotingAdmin';

type Section = 'registry' | 'documents' | 'voting';

/** Záložka Členové & hlasování (Modul 4): interní dokumenty (modul members) a schůze s hlasováním (modul voting). */
export default function MembersTab({ access }: { access: AdminAccess }) {
  const t = useDictionary().admin.members;
  const sections = ([access.members ? 'registry' : null, access.members ? 'documents' : null, access.voting ? 'voting' : null] as const).filter((s): s is Section => s !== null);
  const [active, setActive] = useState<Section>(sections[0] ?? 'documents');
  if (!sections.length) return null;

  const pill = (on: boolean) =>
    `inline-flex items-center gap-2 rounded-xl border-2 px-4 py-2 text-[11px] font-black uppercase tracking-[0.1em] transition focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 ${
      on
        ? 'border-green-600 bg-green-600 text-white dark:border-green-500 dark:bg-green-500 dark:text-black'
        : 'border-black bg-white text-black hover:border-green-600 hover:text-green-700 dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500 dark:hover:text-green-400'
    }`;

  return (
    <div className="space-y-6">
      {sections.length > 1 ? (
        <div role="group" aria-label={t.sectionsLabel} className="flex flex-wrap gap-2">
          {sections.map((s) => (
            <button key={s} type="button" aria-pressed={active === s} onClick={() => setActive(s)} className={pill(active === s)}>
              {t.sections[s]}
            </button>
          ))}
        </div>
      ) : null}
      {active === 'registry' && access.members ? <MemberRegistry canEdit={access.members === 'edit'} /> : null}
      {active === 'documents' && access.members ? <MemberDocumentsAdmin canEdit={access.members === 'edit'} /> : null}
      {active === 'voting' && access.voting ? <VotingAdmin canEdit={access.voting === 'edit'} /> : null}
    </div>
  );
}

type DocForm = { id?: string; title_cs: string; title_en: string; category: MemberDocumentCategory; file_url: string; meeting_date: string | null };
const EMPTY_DOC: DocForm = { title_cs: '', title_en: '', category: 'minutes', file_url: '', meeting_date: null };

function MemberDocumentsAdmin({ canEdit }: { canEdit: boolean }) {
  const dict = useDictionary();
  const lang = useLang();
  const t = dict.admin.members.documents;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<DocForm | null>(null);

  const query = useQuery({
    queryKey: ['admin', 'member-documents'],
    queryFn: () => authFetch<{ items: MemberDocument[]; canEdit: boolean }>('/api/admin/members/documents'),
  });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['admin', 'member-documents'] });

  const save = useMutation({
    mutationFn: (f: DocForm) => {
      const body = JSON.stringify({ title_cs: f.title_cs.trim(), title_en: f.title_en.trim(), category: f.category, file_url: f.file_url, meeting_date: f.meeting_date });
      return f.id ? authFetch(`/api/admin/members/documents/${f.id}`, { method: 'PATCH', body }) : authFetch('/api/admin/members/documents', { method: 'POST', body });
    },
    onSuccess: () => {
      showToast(t.saved, 'success');
      setForm(null);
      refresh();
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  const remove = useMutation({
    mutationFn: (id: string) => authFetch(`/api/admin/members/documents/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      showToast(t.deleted, 'success');
      refresh();
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });

  return (
    <div className="space-y-6">
      <EditorCard
        title={t.title}
        hint={t.hint}
        actions={
          canEdit && !form ? (
            <button type="button" className={primaryButtonClass} onClick={() => setForm(EMPTY_DOC)}>
              <FilePlus2 size={16} aria-hidden="true" />
              {t.add}
            </button>
          ) : null
        }
      >
        {!canEdit ? <Notice tone="info">{dict.admin.states.readOnly}</Notice> : null}
        {form ? <DocumentForm initial={form} saving={save.isPending} onCancel={() => setForm(null)} onSave={(f) => save.mutate(f)} /> : null}
      </EditorCard>

      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : !query.data.items.length ? (
        <div className={`${cardClass} text-center text-sm font-bold text-stone-500 dark:text-stone-400`}>{t.empty}</div>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {query.data.items.map((doc) => (
            <li key={doc.id} className={`${cardClass} space-y-3`}>
              <p className="flex items-start gap-2 font-extrabold text-black dark:text-white">
                <FileText size={18} className="mt-0.5 shrink-0 text-green-600 dark:text-green-400" aria-hidden="true" />
                {pick(doc as unknown as Record<string, unknown>, 'title', lang)}
              </p>
              <p className="text-xs font-black uppercase tracking-[0.12em] text-green-700 dark:text-green-400">
                {dict.taxonomy.memberDocumentCategories[doc.category]}
                {doc.meeting_date ? ` · ${formatDate(doc.meeting_date, lang, { dateStyle: 'medium' })}` : ''}
              </p>
              <div className="flex flex-wrap gap-2">
                <a href={memberDocumentDownloadPath(doc.id)} target="_blank" rel="noopener noreferrer" className={smallButtonClass}>
                  <Download size={14} aria-hidden="true" />
                  {t.download}
                </a>
                {canEdit ? (
                  <>
                    <button type="button" className={smallButtonClass} onClick={() => setForm({ id: doc.id, title_cs: doc.title_cs, title_en: doc.title_en, category: doc.category, file_url: doc.file_url, meeting_date: doc.meeting_date })}>
                      <Pencil size={14} aria-hidden="true" />
                      {t.edit}
                    </button>
                    <button
                      type="button"
                      className={dangerButtonClass}
                      disabled={remove.isPending}
                      onClick={() => window.confirm(fmt(t.confirmDelete, { title: doc.title_cs })) && remove.mutate(doc.id)}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                      {t.delete}
                    </button>
                  </>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function DocumentForm({ initial, saving, onCancel, onSave }: { initial: DocForm; saving: boolean; onCancel: () => void; onSave: (f: DocForm) => void }) {
  const dict = useDictionary();
  const t = dict.admin.members.documents;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const [form, setForm] = useState<DocForm>(initial);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const id = React.useId();

  const upload = async (file: File) => {
    setUploading(true);
    try {
      const data = new FormData();
      data.set('file', file);
      const res = await authFetch<{ path: string }>('/api/admin/uploads?module=members', { method: 'POST', body: data });
      setForm((f) => ({ ...f, file_url: res.path }));
      showToast(t.uploaded, 'success');
    } catch (e) {
      showToast(errorMessage(e), 'error');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <form
      className="space-y-5 rounded-2xl border-2 border-black p-5 dark:border-white"
      onSubmit={(e) => {
        e.preventDefault();
        if (!form.file_url) {
          showToast(t.noFile, 'error');
          return;
        }
        onSave(form);
      }}
    >
      <p className="text-sm font-extrabold text-black dark:text-white">{form.id ? t.edit : t.add}</p>
      <Bilingual>
        <div>
          <label htmlFor={`${id}-cs`} className={labelClass}>
            {t.titleCs}
          </label>
          <input id={`${id}-cs`} required maxLength={200} value={form.title_cs} onChange={(e) => setForm((f) => ({ ...f, title_cs: e.target.value }))} className={inputClass} />
        </div>
        <div>
          <label htmlFor={`${id}-en`} className={labelClass}>
            {t.titleEn}
          </label>
          <input id={`${id}-en`} maxLength={200} value={form.title_en} onChange={(e) => setForm((f) => ({ ...f, title_en: e.target.value }))} className={inputClass} />
        </div>
      </Bilingual>
      <div className="grid gap-5 sm:grid-cols-2">
        <SelectField
          label={t.category}
          value={form.category}
          options={MEMBER_DOCUMENT_CATEGORIES.map((c) => ({ value: c, label: dict.taxonomy.memberDocumentCategories[c] }))}
          onChange={(category) => setForm((f) => ({ ...f, category }))}
        />
        <div>
          <label htmlFor={`${id}-date`} className={labelClass}>
            {t.meetingDate}
          </label>
          <input id={`${id}-date`} type="date" value={form.meeting_date ?? ''} onChange={(e) => setForm((f) => ({ ...f, meeting_date: e.target.value || null }))} className={inputClass} />
        </div>
      </div>
      <div>
        <p className={labelClass}>{t.file}</p>
        <input ref={fileRef} type="file" accept="application/pdf" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={smallButtonClass} disabled={uploading} onClick={() => fileRef.current?.click()}>
            <Upload size={14} aria-hidden="true" />
            {uploading ? t.uploading : t.upload}
          </button>
          {form.file_url ? <span className="font-mono text-xs font-medium text-green-700 dark:text-green-400">✓ {t.uploaded}</span> : null}
        </div>
      </div>
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <button type="button" className={secondaryButtonClass} onClick={onCancel}>
          {t.cancel}
        </button>
        <button type="submit" className={primaryButtonClass} disabled={saving || uploading}>
          {saving ? t.saving : t.save}
        </button>
      </div>
    </form>
  );
}
