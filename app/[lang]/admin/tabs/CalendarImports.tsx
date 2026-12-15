'use client';

import React, { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, RotateCcw, Upload, X } from 'lucide-react';
import Notice from '@/app/components/ui/Notice';
import { checkboxClass, dangerButtonClass, inputClass, labelClass, primaryButtonClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authFetch } from '@/lib/auth-fetch';
import {
  CALENDAR_AUDIENCES,
  CALENDAR_CATEGORIES,
  CALENDAR_SCOPES,
  dateWarnings,
  todayPrague,
  type CalendarAudience,
  type CalendarCategory,
  type CalendarDraft,
  type CalendarImport,
  type CalendarScope,
  type DateWarning,
} from '@/lib/calendar';
import { fmt } from '@/lib/format';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { EditorCard, SelectField, TextArea } from './editor';
import { LoadError, Loading, cardClass, formatDateTime } from './shared';

type PreviewDraft = CalendarDraft & { warnings: DateWarning[]; exists: boolean };
type Row = PreviewDraft & { include: boolean };
type DiffChange = { title: string; before: { start: string; end: string }; after: { start: string; end: string } };
type Preview = {
  kind: 'pdf' | 'ics' | 'text';
  drafts: PreviewDraft[];
  duplicate_import: { id: string; source_label: string; created_at: string } | null;
  previous_import: { id: string; source_label: string; created_at: string } | null;
  diff: { added: string[]; removed: string[]; changed: DiffChange[]; unchanged: number } | null;
};

/**
 * Import termínů (CAL-006/007/008/009/012/020/033/043, AUT-001): soubor nebo text → náhled → ruční kontrola → uložení.
 * Historie importů s vrácením (rollback).
 */
export default function CalendarImports({ canEdit }: { canEdit: boolean }) {
  const dict = useDictionary();
  const lang = useLang();
  const t = dict.admin.calendar.imports;
  const c = dict.calendar;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const id = React.useId();
  const [label, setLabel] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState('');
  const [category, setCategory] = useState<CalendarCategory | 'auto'>('auto');
  const [scope, setScope] = useState<CalendarScope>('fappz');
  const [audience, setAudience] = useState<CalendarAudience>('public');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [supersede, setSupersede] = useState(true);
  const today = React.useMemo(() => todayPrague(), []);

  const history = useQuery({ queryKey: ['admin', 'calendar', 'imports'], queryFn: () => authFetch<{ items: CalendarImport[] }>('/api/admin/calendar/imports') });

  const sourceForm = () => {
    const data = new FormData();
    if (file) data.set('file', file);
    else data.set('text', text);
    return data;
  };

  const analyze = useMutation({
    mutationFn: () => {
      const data = sourceForm();
      data.set('source_label', label.trim());
      data.set('category', category);
      data.set('scope', scope);
      return authFetch<Preview>('/api/admin/calendar/imports/preview', { method: 'POST', body: data });
    },
    onSuccess: (res) => {
      setPreview(res);
      setRows(res.drafts.map((d) => ({ ...d, include: !d.exists })));
      setSupersede(res.previous_import !== null);
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });

  const included = rows.filter((r) => r.include);
  const commit = useMutation({
    mutationFn: () => {
      const data = sourceForm();
      data.set(
        'payload',
        JSON.stringify({
          source_label: label.trim(),
          scope,
          audience,
          supersede_import_id: supersede && preview?.previous_import ? preview.previous_import.id : null,
          entries: included.map((r) => ({
            title: r.title.trim(),
            start_day: r.startDay,
            end_day: r.endDay < r.startDay ? r.startDay : r.endDay,
            start_time: r.startTime,
            end_time: r.startTime ? r.endTime : null,
            category: r.category,
            room_key: r.room_key,
            location: r.location,
            is_tentative: r.is_tentative,
            is_background: r.is_background,
            source_page: r.source_page,
            source_text: r.source_text.slice(0, 400),
            external_uid: r.external_uid,
          })),
        }),
      );
      return authFetch<{ inserted: number; skipped: number }>('/api/admin/calendar/imports', { method: 'POST', body: data });
    },
    onSuccess: (res) => {
      showToast(fmt(t.committed, { inserted: res.inserted, skipped: res.skipped }), 'success');
      setPreview(null);
      setRows([]);
      setFile(null);
      setText('');
      void queryClient.invalidateQueries({ queryKey: ['admin', 'calendar'] });
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });

  const rollback = useMutation({
    mutationFn: (importId: string) => authFetch<{ removed: number }>(`/api/admin/calendar/imports/${importId}/rollback`, { method: 'POST' }),
    onSuccess: (res) => {
      showToast(fmt(t.rolledBackToast, { count: res.removed }), 'success');
      void queryClient.invalidateQueries({ queryKey: ['admin', 'calendar'] });
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });

  const updateRow = (index: number, patch: Partial<Row>) => setRows((list) => list.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  const resetPreview = () => {
    setPreview(null);
    setRows([]);
  };

  return (
    <div className="space-y-6">
      {canEdit ? (
        <EditorCard title={t.title} hint={t.hint}>
          <form
            className="space-y-5"
            onSubmit={(e) => {
              e.preventDefault();
              analyze.mutate();
            }}
          >
            <div>
              <label htmlFor={`${id}-label`} className={labelClass}>
                {t.sourceLabel}
              </label>
              <input id={`${id}-label`} required maxLength={200} value={label} onChange={(e) => setLabel(e.target.value)} className={inputClass} aria-describedby={`${id}-label-h`} />
              <p id={`${id}-label-h`} className="mt-2 text-xs font-medium text-stone-500 dark:text-stone-400">
                {t.sourceLabelHint}
              </p>
            </div>
            <div>
              <p className={labelClass}>{t.file}</p>
              <input
                ref={fileRef}
                type="file"
                accept="application/pdf,.pdf,text/calendar,.ics"
                className="sr-only"
                tabIndex={-1}
                aria-hidden="true"
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null);
                  resetPreview();
                }}
              />
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" className={smallButtonClass} onClick={() => fileRef.current?.click()}>
                  <Upload size={14} aria-hidden="true" />
                  {t.chooseFile}
                </button>
                <span className="font-mono text-xs font-medium text-stone-600 dark:text-stone-300">{file ? file.name : t.noFile}</span>
                {file ? (
                  <button
                    type="button"
                    className={smallButtonClass}
                    aria-label={t.removeFile}
                    onClick={() => {
                      setFile(null);
                      if (fileRef.current) fileRef.current.value = '';
                      resetPreview();
                    }}
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            </div>
            {!file ? (
              <TextArea
                label={t.text}
                rows={5}
                maxLength={100000}
                value={text}
                onChange={(v) => {
                  setText(v);
                  resetPreview();
                }}
              />
            ) : null}
            <div className="grid gap-5 sm:grid-cols-3">
              <SelectField
                label={t.category}
                value={category}
                options={[{ value: 'auto' as const, label: t.categoryAuto }, ...CALENDAR_CATEGORIES.map((v) => ({ value: v, label: c.categories[v] }))]}
                onChange={(v) => setCategory(v)}
              />
              <SelectField label={t.scope} value={scope} options={CALENDAR_SCOPES.map((v) => ({ value: v, label: c.scopes[v] }))} onChange={(v) => setScope(v)} />
              <SelectField label={t.audience} value={audience} options={CALENDAR_AUDIENCES.map((v) => ({ value: v, label: c.audiences[v] }))} onChange={(v) => setAudience(v)} />
            </div>
            <div className="flex justify-end">
              <button type="submit" className={primaryButtonClass} disabled={analyze.isPending || !label.trim() || (!file && !text.trim())}>
                <FileText size={16} aria-hidden="true" />
                {analyze.isPending ? t.analyzing : t.analyze}
              </button>
            </div>
          </form>

          {preview ? (
            <div className="space-y-5 border-t-2 border-black pt-5 dark:border-white">
              {preview.duplicate_import ? (
                <Notice tone="error">{fmt(t.duplicateImport, { date: formatDateTime(preview.duplicate_import.created_at, lang), label: preview.duplicate_import.source_label })}</Notice>
              ) : null}
              {preview.previous_import ? (
                <div className="space-y-3 rounded-2xl border-2 border-black p-4 dark:border-white">
                  <p className="text-sm font-bold text-black dark:text-white">{fmt(t.previousFound, { label: preview.previous_import.source_label, date: formatDateTime(preview.previous_import.created_at, lang) })}</p>
                  {preview.diff ? (
                    <div className="space-y-2 text-sm font-medium text-black dark:text-white">
                      <p className="text-xs font-black uppercase tracking-[0.12em] text-green-700 dark:text-green-400">{t.diffTitle}</p>
                      {preview.diff.added.length ? (
                        <p>
                          <span className="font-black">{fmt(t.diffAdded, { count: preview.diff.added.length })}:</span> {preview.diff.added.slice(0, 15).join(', ')}
                        </p>
                      ) : null}
                      {preview.diff.removed.length ? (
                        <p>
                          <span className="font-black">{fmt(t.diffRemoved, { count: preview.diff.removed.length })}:</span> {preview.diff.removed.slice(0, 15).join(', ')}
                        </p>
                      ) : null}
                      {preview.diff.changed.length ? (
                        <div>
                          <p className="font-black">{fmt(t.diffChanged, { count: preview.diff.changed.length })}:</p>
                          <ul className="ml-4 list-disc">
                            {preview.diff.changed.slice(0, 15).map((ch) => (
                              <li key={ch.title}>
                                {ch.title}: {ch.before.start}–{ch.before.end} → <strong>{ch.after.start}–{ch.after.end}</strong>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ) : null}
                      <p className="text-xs text-stone-500 dark:text-stone-400">{fmt(t.diffUnchanged, { count: preview.diff.unchanged })}</p>
                    </div>
                  ) : null}
                  <label className="flex items-start gap-3 text-sm font-bold text-black dark:text-white">
                    <input type="checkbox" className={`${checkboxClass} mt-0.5`} checked={supersede} onChange={(e) => setSupersede(e.target.checked)} />
                    {t.supersede}
                  </label>
                </div>
              ) : null}

              {!rows.length ? (
                <Notice tone="info">{t.noDrafts}</Notice>
              ) : (
                <>
                  <div>
                    <h3 className="text-base font-extrabold text-black dark:text-white">{fmt(t.reviewTitle, { count: rows.length })}</h3>
                    <p className="mt-1 text-xs font-medium text-stone-500 dark:text-stone-400">{t.reviewHint}</p>
                  </div>
                  <ul className="space-y-3">
                    {rows.map((row, index) => {
                      const warnings = dateWarnings(row.startDay, row.endDay < row.startDay ? row.startDay : row.endDay, today);
                      return (
                        <li key={`${index}-${row.source_text}`} className={`space-y-3 rounded-2xl border-2 p-3 ${row.include ? 'border-black dark:border-white' : 'border-black/20 opacity-60 dark:border-white/20'}`}>
                          <div className="flex flex-wrap items-center gap-3">
                            <input type="checkbox" className={checkboxClass} checked={row.include} onChange={(e) => updateRow(index, { include: e.target.checked })} aria-label={t.include} />
                            <input
                              value={row.title}
                              maxLength={200}
                              onChange={(e) => updateRow(index, { title: e.target.value })}
                              className={`${inputClass} min-w-0 flex-1 py-2`}
                              aria-label={dict.admin.calendar.titleCs}
                            />
                            <select
                              value={row.category}
                              onChange={(e) => updateRow(index, { category: e.target.value as CalendarCategory })}
                              className={`${inputClass} w-auto py-2`}
                              aria-label={c.category}
                            >
                              {CALENDAR_CATEGORIES.map((v) => (
                                <option key={v} value={v}>
                                  {c.categories[v]}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <input type="date" value={row.startDay} onChange={(e) => updateRow(index, { startDay: e.target.value })} className={`${inputClass} w-auto py-2`} aria-label={dict.admin.calendar.startDay} />
                            <input type="time" value={row.startTime ?? ''} onChange={(e) => updateRow(index, { startTime: e.target.value || null })} className={`${inputClass} w-auto py-2`} aria-label={dict.admin.calendar.startTime} />
                            <span aria-hidden="true">–</span>
                            <input type="date" value={row.endDay} min={row.startDay} onChange={(e) => updateRow(index, { endDay: e.target.value })} className={`${inputClass} w-auto py-2`} aria-label={dict.admin.calendar.endDay} />
                            <input type="time" value={row.endTime ?? ''} disabled={!row.startTime} onChange={(e) => updateRow(index, { endTime: e.target.value || null })} className={`${inputClass} w-auto py-2`} aria-label={dict.admin.calendar.endTime} />
                            <label className="flex items-center gap-2 text-xs font-bold text-black dark:text-white">
                              <input type="checkbox" className={checkboxClass} checked={row.is_tentative} onChange={(e) => updateRow(index, { is_tentative: e.target.checked })} />
                              {c.tentative}
                            </label>
                            <label className="flex items-center gap-2 text-xs font-bold text-black dark:text-white">
                              <input type="checkbox" className={checkboxClass} checked={row.is_background} onChange={(e) => updateRow(index, { is_background: e.target.checked })} />
                              {dict.admin.calendar.background}
                            </label>
                          </div>
                          <p className="text-[11px] font-medium text-stone-500 dark:text-stone-400">
                            {row.source_page ? `${fmt(t.page, { page: row.source_page })} · ` : ''}
                            {row.location ? `${row.location} · ` : ''}
                            <span className="font-mono">{row.source_text}</span>
                          </p>
                          {row.exists ? <p className="text-xs font-black text-amber-700 dark:text-amber-400">{t.exists}</p> : null}
                          {warnings.length ? <p className="text-xs font-black text-red-700 dark:text-red-400">{warnings.map((w) => c.warnings[w]).join(' ')}</p> : null}
                        </li>
                      );
                    })}
                  </ul>
                  <div className="flex justify-end">
                    <button type="button" className={primaryButtonClass} disabled={commit.isPending || !included.length || preview.duplicate_import !== null} onClick={() => commit.mutate()}>
                      {commit.isPending ? t.committing : fmt(t.commit, { count: included.length })}
                    </button>
                  </div>
                </>
              )}
            </div>
          ) : null}
        </EditorCard>
      ) : (
        <Notice tone="info">{dict.admin.states.readOnly}</Notice>
      )}

      <section className={`${cardClass} space-y-4`} aria-labelledby="calendar-import-history">
        <h2 id="calendar-import-history" className="text-base font-extrabold text-black dark:text-white">
          {t.historyTitle}
        </h2>
        {history.isPending ? (
          <Loading />
        ) : history.isError ? (
          <LoadError message={errorMessage(history.error)} onRetry={() => void history.refetch()} />
        ) : !history.data.items.length ? (
          <p className="text-sm font-bold text-stone-500 dark:text-stone-400">{t.historyEmpty}</p>
        ) : (
          <ul className="divide-y-2 divide-black/10 dark:divide-white/15">
            {history.data.items.map((imp) => (
              <li key={imp.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="font-extrabold text-black dark:text-white">{imp.source_label}</p>
                  <p className="text-xs font-medium text-stone-600 dark:text-stone-300">
                    {t.kinds[imp.kind]} · {formatDateTime(imp.created_at, lang)}
                    {imp.created_by_email ? ` · ${imp.created_by_email}` : ''}
                    {imp.file_name ? ` · ${imp.file_name}` : ''} · {fmt(t.entriesCount, { count: imp.entries_count })}
                  </p>
                  {imp.rolled_back_at ? <p className="text-xs font-black text-red-700 dark:text-red-400">{fmt(t.rolledBack, { date: formatDateTime(imp.rolled_back_at, lang) })}</p> : null}
                  {!imp.rolled_back_at && imp.superseded_by ? <p className="text-xs font-black text-stone-500 dark:text-stone-400">{t.superseded}</p> : null}
                </div>
                <div className="flex flex-wrap gap-2">
                  {imp.file_path && !imp.rolled_back_at && !imp.superseded_by ? (
                    <a href={`/api/calendar/sources/${imp.id}`} target="_blank" rel="noopener noreferrer" className={smallButtonClass}>
                      <FileText size={14} aria-hidden="true" />
                      {t.downloadSource}
                    </a>
                  ) : null}
                  {canEdit && !imp.rolled_back_at ? (
                    <button
                      type="button"
                      className={dangerButtonClass}
                      disabled={rollback.isPending}
                      onClick={() => window.confirm(fmt(t.confirmRollback, { label: imp.source_label })) && rollback.mutate(imp.id)}
                    >
                      <RotateCcw size={14} aria-hidden="true" />
                      {t.rollback}
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
