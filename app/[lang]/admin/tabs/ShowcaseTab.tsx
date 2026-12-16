'use client';

/* eslint-disable @next/next/no-img-element -- náhledy z vlastního API */
import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';
import { ENTRY_KINDS, SEASONS, type Entry, type ShowcaseConfig } from '@/lib/showcase';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { EditorCard } from './editor';
import FinForm, { type Values } from './FinForm';
import { LoadError, Loading, formatDateTime } from './shared';

type Album = { id: string; slug: string; title_cs: string; title_en: string; taken_on: string; published: boolean; photos: { id: string; approved: boolean; blurry: boolean }[] };
type Data = { config: ShowcaseConfig; entries: Entry[]; albums: Album[]; ideas: { id: string; title: string; body: string; author: string; status: string; created_at: string }[] };

const SECTIONS = ['pages', 'gallery', 'ideas', 'settings'] as const;
const box = 'space-y-2 rounded-xl border-2 border-black p-3 text-sm font-medium text-black dark:border-white dark:text-white';
const EMPTY_ENTRY: Values = { kind: 'page', slug: '', title_cs: '', title_en: '', body_cs: '', body_en: '', meta: '', position: 0, published: false };
const EMPTY_ALBUM: Values = { slug: '', title_cs: '', title_en: '', taken_on: null, published: false };
const pick = (source: object, keys: Values) => Object.fromEntries(Object.keys(keys).map((k) => [k, (source as Values)[k]])) as Values;

export default function ShowcaseTab({ canEdit }: { canEdit: boolean }) {
  const t = useDictionary().admin.showcase;
  const lang = useLang();
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const client = useQueryClient();
  const [section, setSection] = useState<(typeof SECTIONS)[number]>('pages');
  const [entry, setEntry] = useState<{ id?: string; values: Values } | null>(null);
  const [album, setAlbum] = useState<{ id?: string; values: Values } | null>(null);
  const [uploading, setUploading] = useState('');
  const query = useQuery({ queryKey: ['admin', 'showcase'], queryFn: () => authFetch<Data>('/api/admin/showcase') });
  const refresh = () => client.invalidateQueries({ queryKey: ['admin', 'showcase'] });
  const mutation = useMutation({
    mutationFn: (body: unknown) => authFetch('/api/admin/showcase', { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: () => {
      showToast(t.saved, 'success');
      void refresh();
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  const d = query.data;
  const busy = mutation.isPending;
  const post = (body: unknown) => mutation.mutate(body);
  const remove = (table: string, id: string) => window.confirm(t.deleteConfirm) && post({ action: 'delete', table, id });
  const f = t.fields;

  const upload = async (albumId: string, files: FileList) => {
    let done = 0;
    for (const file of Array.from(files).slice(0, 100)) {
      setUploading(fmt(t.uploading, { n: ++done, total: Math.min(files.length, 100) }));
      const form = new FormData();
      form.set('album', albumId);
      form.set('file', file);
      try {
        await authFetch('/api/admin/showcase/photos', { method: 'POST', body: form });
      } catch (e) {
        showToast(`${file.name}: ${errorMessage(e)}`, 'error');
      }
    }
    setUploading('');
    void refresh();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        {SECTIONS.map((s) => <button key={s} type="button" aria-pressed={section === s} className={`${smallButtonClass} ${section === s ? 'ring-2 ring-green-500' : ''}`} onClick={() => setSection(s)}>{t.sections[s]}</button>)}
        <Link href={`/${lang}/objevuj`} className={smallButtonClass}>{t.open}</Link>
      </div>

      {section === 'pages' ? (
        <EditorCard title={t.sections.pages} hint={t.pagesHint}>
          {canEdit ? (
            <FinForm
              key={entry?.id ?? 'new'}
              busy={busy}
              submit={t.save}
              cancel={t.cancel}
              onCancel={entry ? () => setEntry(null) : undefined}
              initial={entry?.values ?? EMPTY_ENTRY}
              fields={[
                { key: 'kind', label: f.kind, type: 'select', options: ENTRY_KINDS.map((k) => ({ value: k, label: t.kinds[k] })) },
                { key: 'slug', label: f.slug }, { key: 'title_cs', label: f.title_cs }, { key: 'title_en', label: f.title_en },
                { key: 'body_cs', label: f.body_cs, type: 'textarea' }, { key: 'body_en', label: f.body_en, type: 'textarea' },
                { key: 'meta', label: f.meta }, { key: 'position', label: f.position, type: 'number' }, { key: 'published', label: f.published, type: 'check' },
              ]}
              onSubmit={(v, reset) => {
                post({ action: 'entry', id: entry?.id, row: { ...v, kind: v.kind ?? 'page' } });
                reset();
                setEntry(null);
              }}
            />
          ) : null}
          {d.entries.map((e) => (
            <div key={e.id} className={`${box} flex flex-wrap items-center justify-between gap-2`}>
              <span>{e.published ? '✓' : '○'} {t.kinds[e.kind]} {e.slug} · {e.title_cs}</span>
              {canEdit ? (
                <span className="flex gap-2">
                  <button type="button" className={smallButtonClass} onClick={() => setEntry({ id: e.id, values: pick(e, EMPTY_ENTRY) })}>{t.edit}</button>
                  <button type="button" className={smallButtonClass} disabled={busy} onClick={() => remove('showcase_entries', e.id)}>{t.delete}</button>
                </span>
              ) : null}
            </div>
          ))}
        </EditorCard>
      ) : null}

      {section === 'gallery' ? (
        <EditorCard title={t.sections.gallery} hint={t.galleryHint}>
          {canEdit ? (
            <FinForm
              key={album?.id ?? 'new'}
              busy={busy}
              submit={t.save}
              cancel={t.cancel}
              onCancel={album ? () => setAlbum(null) : undefined}
              initial={album?.values ?? EMPTY_ALBUM}
              fields={[{ key: 'slug', label: f.slug }, { key: 'title_cs', label: f.title_cs }, { key: 'title_en', label: f.title_en }, { key: 'taken_on', label: f.taken_on, type: 'date' }, { key: 'published', label: f.published, type: 'check' }]}
              onSubmit={(v, reset) => {
                post({ action: 'album', id: album?.id, row: v });
                reset();
                setAlbum(null);
              }}
            />
          ) : null}
          {uploading ? <p role="status" className="text-sm font-bold text-black dark:text-white">{uploading}</p> : null}
          {d.albums.map((a) => (
            <div key={a.id} className={box}>
              <p><strong>{a.published ? '✓' : '○'} {a.title_cs}</strong> · {a.taken_on} · {fmt(t.photos, { n: a.photos.length })}</p>
              <ul className="flex flex-wrap gap-2">
                {a.photos.map((p) => (
                  <li key={p.id} className="text-center">
                    <img src={`/api/gallery/photo/${p.id}?size=thumb`} alt="" loading="lazy" className="h-16 w-24 rounded-lg object-cover" />
                    {p.blurry ? <span className="block text-xs font-bold text-red-600 dark:text-red-400">{t.blurry}</span> : null}
                    {canEdit && !p.approved ? <button type="button" className="block text-xs font-bold text-green-700 underline dark:text-green-400" onClick={() => post({ action: 'approve', id: p.id })}>{t.approve}</button> : null}
                    {canEdit ? <button type="button" className="text-xs underline" onClick={() => remove('gallery_photos', p.id)}>{t.delete}</button> : null}
                  </li>
                ))}
              </ul>
              {canEdit ? (
                <span className="flex flex-wrap items-center gap-2">
                  <input type="file" multiple accept="image/*" aria-label={`${t.upload}: ${a.title_cs}`} disabled={!!uploading} onChange={(e) => e.target.files && void upload(a.id, e.target.files)} />
                  <button type="button" className={smallButtonClass} onClick={() => setAlbum({ id: a.id, values: pick(a, EMPTY_ALBUM) })}>{t.edit}</button>
                  <button type="button" className={smallButtonClass} disabled={busy} onClick={() => remove('gallery_albums', a.id)}>{t.delete}</button>
                </span>
              ) : null}
            </div>
          ))}
        </EditorCard>
      ) : null}

      {section === 'ideas' ? (
        <EditorCard title={t.sections.ideas} hint={t.ideasHint}>
          {d.ideas.length ? null : <p className={box}>{t.nothing}</p>}
          {d.ideas.map((i) => (
            <div key={i.id} className={box}>
              <p><strong>{i.title}</strong> · {formatDateTime(i.created_at, lang)} · {t.ideaStatus[i.status as 'new']} {i.author}</p>
              <p className="whitespace-pre-line">{i.body}</p>
              {canEdit ? (
                <span className="flex gap-2">
                  {i.status === 'new' ? (['accepted', 'rejected'] as const).map((status) => <button key={status} type="button" className={smallButtonClass} disabled={busy} onClick={() => post({ action: 'idea', id: i.id, status })}>{t.decide[status]}</button>) : null}
                  <button type="button" className={smallButtonClass} disabled={busy} onClick={() => remove('ideas', i.id)}>{t.delete}</button>
                </span>
              ) : null}
            </div>
          ))}
        </EditorCard>
      ) : null}

      {section === 'settings' ? <Settings key={JSON.stringify(d.config)} initial={d.config} busy={busy} canEdit={canEdit} onSave={(config) => post({ action: 'config', config })} /> : null}
    </div>
  );
}

function Settings({ initial, busy, canEdit, onSave }: { initial: ShowcaseConfig; busy: boolean; canEdit: boolean; onSave: (c: ShowcaseConfig) => void }) {
  const t = useDictionary().admin.showcase;
  return (
    <EditorCard title={t.sections.settings} hint={t.embedHint}>
      {canEdit ? (
        <FinForm
          busy={busy}
          submit={t.save}
          initial={initial as unknown as Values}
          fields={[{ key: 'season', label: t.fields.season, type: 'select', options: SEASONS.map((s) => ({ value: s, label: t.seasons[s] })) }, { key: 'finance_public', label: t.fields.finance_public, type: 'check' }, { key: 'embed', label: t.fields.embed, type: 'check' }]}
          onSubmit={(v) => onSave({ season: (v.season ?? 'none') as ShowcaseConfig['season'], finance_public: !!v.finance_public, embed: !!v.embed })}
        />
      ) : null}
    </EditorCard>
  );
}
