'use client';

import React, { useMemo, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Calendar, Plus, Trash2, Loader2, Save, X, Edit2, FileUp } from 'lucide-react';
import { useToast } from '../../../../context/ToastContext';
import ConfirmModal from '@/app/components/ConfirmModal';
import { SkeletonTabContent } from '../../../components/Skeleton';
import {
  SCHEDULE_CATEGORIES,
  SCHEDULE_SCOPES,
  STUDY_FORMS,
  type ExtractedScheduleRow,
  type ScheduleExtractResult,
  type ScheduleScope,
} from '@/lib/schedule/pdf-extract';
import { buildScheduleFingerprint } from '@/lib/schedule/fingerprint';

type ScheduleRow = {
  id: string;
  title: string;
  title_en: string | null;
  start_date: string;
  end_date: string | null;
  category: string;
  scope: ScheduleScope | null;
  study_form: string | null;
  academic_year: string | null;
  source_document: string | null;
  location: string | null;
};

const EMPTY_FORM = { title: '', title_en: '', start_date: '', end_date: '', category: 'other', scope: 'CZU', study_form: 'all', academic_year: '', location: '' };

const SCOPE_BADGE: Record<string, string> = {
  CZU: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  FAPPZ: 'bg-lime-50 text-lime-700 border-lime-200',
  OTHER: 'bg-stone-100 text-stone-500 border-stone-200',
};
const scopeBadge = (s: string | null | undefined) => SCOPE_BADGE[s || 'CZU'] || 'bg-sky-50 text-sky-700 border-sky-200';

const inputCls = 'w-full bg-stone-50 border-none rounded-xl px-4 py-3 font-bold text-stone-700 focus:ring-2 focus:ring-green-500 transition';
const cellInput = 'w-full bg-white border border-stone-200 rounded-lg px-2 py-1 text-xs font-semibold text-stone-700 focus:ring-2 focus:ring-green-500';
const labelCls = 'text-[10px] font-black uppercase tracking-widest text-stone-400 px-1';

const fmt = (iso: string | null | undefined, lang: string) => (iso ? new Date(iso).toLocaleDateString(lang === 'en' ? 'en-GB' : 'cs-CZ') : '');

export default function ScheduleTab({ dict, readOnly = false }: { dict: any; readOnly?: boolean }) {
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const sd = dict?.schedule || {};
  const t = sd.admin || {};
  const params = useParams();
  const lang = params?.lang === 'en' ? 'en' : 'cs';
  const catLabel = (c: string) => sd.categories?.[c] || c;
  const scopeLabel = (s: string | null | undefined) => sd.scopes?.[s || 'CZU'] || s || 'ČZU';
  const formLabel = (f: string | null | undefined) => sd.studyForms?.[f || 'all'] || f;

  const [isAdding, setIsAdding] = useState(false);
  const [editingItem, setEditingItem] = useState<ScheduleRow | null>(null);
  const [formData, setFormData] = useState({ ...EMPTY_FORM });
  const [scopeFilter, setScopeFilter] = useState<string>('');
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [sourceToDelete, setSourceToDelete] = useState('');
  const [preview, setPreview] = useState<ScheduleExtractResult | null>(null);
  const [rows, setRows] = useState<ExtractedScheduleRow[]>([]);
  const [parsing, setParsing] = useState(false);
  const [importMode, setImportMode] = useState<'skip' | 'update'>('skip');
  // otisky z okamžiku vytěžení: po úpravě názvu/data už štítek duplicity neplatí
  const [parsedKeys, setParsedKeys] = useState<Record<string, string>>({});
  const importingRef = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalConfig, setModalConfig] = useState<{ title: string; message: string; onConfirm: () => void }>({ title: '', message: '', onConfirm: () => {} });

  const handleEdit = (item: ScheduleRow) => {
    setEditingItem(item);
    setFormData({
      title: item.title || '',
      title_en: item.title_en || '',
      start_date: item.start_date ? String(item.start_date).slice(0, 10) : '',
      end_date: item.end_date ? String(item.end_date).slice(0, 10) : '',
      category: item.category || 'other',
      scope: item.scope || 'CZU',
      study_form: item.study_form || 'all',
      academic_year: item.academic_year || '',
      location: item.location || '',
    });
    setIsAdding(true);
  };

  const handleCancel = () => {
    setIsAdding(false);
    setEditingItem(null);
    setFormData({ ...EMPTY_FORM });
  };

  const { data: schedule = [], isLoading } = useQuery({
    queryKey: ['admin_schedule'],
    queryFn: async () => {
      const { data } = await supabase.from('academic_schedule').select('*').order('start_date', { ascending: true });
      return (data || []) as ScheduleRow[];
    },
  });

  const filtered = useMemo(() => (scopeFilter ? schedule.filter((s) => (s.scope || 'CZU') === scopeFilter) : schedule), [schedule, scopeFilter]);

  const saveMutation = useMutation({
    mutationFn: async (newData: typeof EMPTY_FORM) => {
      const payload = { ...newData, end_date: newData.end_date || null, title_en: newData.title_en || null, academic_year: newData.academic_year || null, location: newData.location?.trim() || null };
      if (editingItem) {
        const { error } = await supabase.from('academic_schedule').update(payload).eq('id', editingItem.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('academic_schedule').insert([payload]);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin_schedule'] });
      showToast(editingItem ? 'Termín upraven' : 'Termín přidán do harmonogramu', 'success');
      handleCancel();
    },
    onError: (err: any) => showToast(err.message, 'error'),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('academic_schedule').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin_schedule'] });
      showToast('Termín smazán', 'success');
    },
    onError: (err: any) => showToast(err.message, 'error'),
  });

  const sources = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of schedule) if (s.source_document) m.set(s.source_document, (m.get(s.source_document) || 0) + 1);
    return Array.from(m.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [schedule]);

  const bulkDeleteMutation = useMutation({
    mutationFn: async (arg: { ids?: string[]; source?: string }) => {
      if (arg.source) {
        const { error, count } = await supabase.from('academic_schedule').delete({ count: 'exact' }).eq('source_document', arg.source);
        if (error) throw error;
        return count ?? 0;
      }
      const ids = arg.ids || [];
      for (let i = 0; i < ids.length; i += 200) {
        const { error } = await supabase.from('academic_schedule').delete().in('id', ids.slice(i, i + 200));
        if (error) throw error;
      }
      return ids.length;
    },
    onSuccess: (count) => {
      queryClient.invalidateQueries({ queryKey: ['admin_schedule'] });
      setChecked(new Set());
      setSourceToDelete('');
      showToast(String(t.deleted || 'Smazáno {count}').replace('{count}', String(count)), 'success');
    },
    onError: (err: any) => showToast(err.message, 'error'),
  });

  const confirmDeleteSelected = () => {
    const ids = Array.from(checked);
    if (!ids.length) return;
    setModalConfig({
      title: String(t.deleteSelected || 'Smazat vybrané ({count})').replace('{count}', String(ids.length)),
      message: String(t.deleteSelectedConfirm || '').replace('{count}', String(ids.length)),
      onConfirm: () => bulkDeleteMutation.mutate({ ids }),
    });
    setModalOpen(true);
  };
  const confirmDeleteSource = (source: string) => {
    if (!source) return;
    const count = sources.find(([s]) => s === source)?.[1] || 0;
    setModalConfig({
      title: t.deleteBySource || 'Smazat vše ze souboru…',
      message: String(t.deleteBySourceConfirm || '').replace('{count}', String(count)).replace('{file}', source),
      onConfirm: () => bulkDeleteMutation.mutate({ source }),
    });
    setModalOpen(true);
  };
  const toggleChecked = (id: string) =>
    setChecked((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const isDup = (r: ExtractedScheduleRow) => !!r.isDuplicate && parsedKeys[r.key] === buildScheduleFingerprint(r);

  const importMutation = useMutation({
    mutationFn: async () => {
      const selected = rows.filter((r) => r.selected && r.title && r.start_date);
      const payload = selected.map((r) => ({
        title: r.title,
        title_en: r.title_en || null,
        start_date: r.start_date,
        end_date: r.end_date && r.end_date !== r.start_date ? r.end_date : null,
        category: r.category,
        scope: r.scope,
        study_form: r.study_form,
        academic_year: r.academic_year || preview?.academic_year || null,
        source_document: preview?.source_document || null,
        location: r.location?.trim() || null,
      }));
      const { data } = await supabase.auth.getSession();
      const res = await fetch('/api/admin/schedule/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(data.session?.access_token ? { Authorization: `Bearer ${data.session.access_token}` } : {}) },
        body: JSON.stringify({ rows: payload, mode: importMode }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json) throw new Error(json?.error || `HTTP ${res.status}`);
      const unchecked = rows.filter((r) => !r.selected && isDup(r)).length;
      return { inserted: Number(json.inserted), updated: Number(json.updated), skipped: Number(json.skipped) + unchecked };
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['admin_schedule'] });
      const msg = String(t.importResult || 'Přidáno {inserted}, aktualizováno {updated}, přeskočeno {skipped} duplicit')
        .replace('{inserted}', String(result.inserted))
        .replace('{updated}', String(result.updated))
        .replace('{skipped}', String(result.skipped));
      showToast(msg, 'success');
      setPreview(null);
      setRows([]);
    },
    onError: (err: any) => showToast(err.message, 'error'),
    onSettled: () => {
      importingRef.current = false;
    },
  });

  const runImport = () => {
    if (importingRef.current) return;
    importingRef.current = true;
    importMutation.mutate();
  };

  // v režimu aktualizace předzaškrtne duplicity se změnou, v režimu přeskočení všechny duplicity odškrtne
  const changeImportMode = (mode: 'skip' | 'update') => {
    setImportMode(mode);
    setRows((rs) => rs.map((r) => (isDup(r) ? { ...r, selected: mode === 'update' && !!r.hasDiff } : r)));
  };

  const onPickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setParsing(true);
    try {
      const { data } = await supabase.auth.getSession();
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/admin/schedule/parse-pdf', {
        method: 'POST',
        headers: data.session?.access_token ? { Authorization: `Bearer ${data.session.access_token}` } : {},
        body: fd,
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json) throw new Error(json?.error || t.parseError || 'PDF error');
      const result = json as ScheduleExtractResult;
      setPreview(result);
      setRows(result.rows);
      setImportMode('skip');
      setParsedKeys(Object.fromEntries(result.rows.map((r) => [r.key, buildScheduleFingerprint(r)])));
      if (!result.rows.length) showToast(t.noRows || 'Žádné termíny', 'error');
    } catch (err: any) {
      showToast(`${t.parseError || 'PDF error'}: ${err?.message || ''}`, 'error');
    } finally {
      setParsing(false);
    }
  };

  const updateRow = (key: string, patch: Partial<ExtractedScheduleRow>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const selectedCount = rows.filter((r) => r.selected).length;
  const dupCount = rows.filter(isDup).length;
  // hromadné zaškrtnutí nechá duplicity v režimu přeskočení odškrtnuté
  const selectable = (r: ExtractedScheduleRow) => !isDup(r) || (importMode === 'update' && !!r.hasDiff);

  const deleteItem = (id: string) => {
    setModalConfig({ title: 'Smazat termín?', message: 'Opravdu chcete tento termín z harmonogramu smazat?', onConfirm: () => deleteMutation.mutate(id) });
    setModalOpen(true);
  };

  if (isLoading) return <SkeletonTabContent />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-6 rounded-[2rem] border shadow-sm">
        <h2 className="text-xl font-bold flex items-center gap-3">
          <Calendar className="text-green-600" />
          {dict.admin.tabSchedule}
        </h2>
        {!readOnly && (
          <div className="flex flex-wrap items-center gap-2">
            <input ref={fileRef} type="file" accept="application/pdf,.pdf" className="hidden" onChange={onPickFile} />
            <button
              onClick={() => fileRef.current?.click()}
              disabled={parsing}
              className="bg-white border border-green-200 text-green-700 px-5 py-3 rounded-2xl font-bold flex items-center gap-2 hover:bg-green-50 transition disabled:opacity-60"
            >
              {parsing ? <Loader2 size={20} className="animate-spin" /> : <FileUp size={20} />}
              {parsing ? t.parsing || 'Zpracovávám…' : t.uploadPdf || 'Nahrát PDF (vytěžit termíny)'}
            </button>
            <button
              onClick={() => (isAdding ? handleCancel() : setIsAdding(true))}
              className="bg-green-600 text-white px-6 py-3 rounded-2xl font-bold flex items-center gap-2 hover:bg-green-500 transition shadow-lg shadow-green-900/20"
            >
              {isAdding ? <X size={20} /> : <Plus size={20} />}
              {isAdding ? t.cancel || 'Zrušit' : t.addTerm || 'Přidat termín'}
            </button>
          </div>
        )}
      </div>

      {preview && (
        <div className="bg-white p-6 md:p-8 rounded-[2.5rem] border border-green-100 shadow-xl space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h3 className="text-lg font-black text-stone-900">{t.previewTitle}</h3>
              <p className="text-sm text-stone-500 max-w-2xl">{t.previewHint}</p>
            </div>
            <div className="flex flex-wrap gap-2 text-[11px] font-bold">
              <span className="px-3 py-1 rounded-full bg-stone-100 text-stone-600">{t.source}: {preview.source_document}</span>
              {preview.academic_year && <span className="px-3 py-1 rounded-full bg-amber-50 text-amber-700">{t.detectedYear}: {preview.academic_year}</span>}
              <span className={`px-3 py-1 rounded-full border ${scopeBadge(preview.document_scope)}`}>{t.detectedScope}: {scopeLabel(preview.document_scope)}</span>
              {preview.skipped_pages > 0 && <span className="px-3 py-1 rounded-full bg-stone-100 text-stone-500">{t.skippedPages}: {preview.skipped_pages}</span>}
              {preview.layout === 'generic' && <span className="px-3 py-1 rounded-full bg-amber-50 text-amber-700">{t.layoutGeneric}</span>}
            </div>
          </div>

          {rows.length === 0 ? (
            <div className="p-10 text-center text-stone-400 font-bold border border-dashed rounded-2xl">{t.noRows}</div>
          ) : (
            <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-sm font-black text-stone-700">
                <span className="text-green-700">{t.newCount || 'Nové'}: {rows.length - dupCount}</span>
                <span className="text-stone-300 mx-2">·</span>
                <span className="text-amber-700">{t.duplicateCount || 'Duplicity'}: {dupCount}</span>
              </div>
              <div role="group" aria-label={t.importMode || 'Režim importu'} className="inline-flex rounded-full border border-stone-200 bg-stone-50 p-0.5">
                {(
                  [
                    ['skip', t.modeSkip || 'Přeskočit duplicity'],
                    ['update', t.modeUpdate || 'Aktualizovat existující'],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={importMode === mode}
                    disabled={importMutation.isPending}
                    onClick={() => changeImportMode(mode)}
                    className={`px-3 py-1.5 rounded-full text-xs font-black transition ${importMode === mode ? 'bg-stone-900 text-white' : 'text-stone-500 hover:text-green-700'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="overflow-x-auto border border-stone-100 rounded-2xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-green-50/60">
                  <tr>
                    <th className="p-2 w-8">
                      <input
                        type="checkbox"
                        checked={selectedCount > 0 && rows.filter(selectable).every((r) => r.selected)}
                        onChange={(e) => setRows((rs) => rs.map((r) => ({ ...r, selected: e.target.checked && selectable(r) })))}
                        aria-label={t.selectAll}
                      />
                    </th>
                    {[t.colFrom, t.colTo, t.colTitle, t.colCategory, t.colScope, t.colForm].map((h: string) => (
                      <th key={h} className="p-2 text-[10px] font-black uppercase tracking-widest text-green-800">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-50">
                  {rows.map((r) => (
                    <tr key={r.key} className={r.selected ? '' : 'opacity-50'}>
                      <td className="p-2 align-top">
                        <input type="checkbox" checked={r.selected} onChange={(e) => updateRow(r.key, { selected: e.target.checked })} />
                      </td>
                      <td className="p-2 align-top w-32">
                        <input type="date" className={cellInput} value={r.start_date} onChange={(e) => updateRow(r.key, { start_date: e.target.value })} />
                      </td>
                      <td className="p-2 align-top w-32">
                        <input type="date" className={cellInput} value={r.end_date || ''} onChange={(e) => updateRow(r.key, { end_date: e.target.value || null })} />
                      </td>
                      <td className="p-2 align-top min-w-[260px]">
                        {isDup(r) && (
                          <span className={`inline-block mb-1 px-2 py-0.5 rounded-full text-[10px] font-black ${r.hasDiff ? 'bg-amber-100 text-amber-800' : 'bg-stone-200 text-stone-600'}`}>
                            {r.hasDiff ? t.existsUpdatable || 'Existuje – lze aktualizovat' : t.exists || 'Již existuje'}
                          </span>
                        )}
                        <input className={cellInput} value={r.title} onChange={(e) => updateRow(r.key, { title: e.target.value })} />
                        <input
                          className={`${cellInput} mt-1 font-normal italic`}
                          placeholder="EN"
                          value={r.title_en || ''}
                          onChange={(e) => updateRow(r.key, { title_en: e.target.value || null })}
                        />
                        <input
                          className={`${cellInput} mt-1 font-normal`}
                          placeholder={`📍 ${sd.locationLabel || 'Místo / Místnosti'}`}
                          aria-label={sd.locationLabel || 'Místo / Místnosti'}
                          value={r.location || ''}
                          onChange={(e) => updateRow(r.key, { location: e.target.value || null })}
                        />
                      </td>
                      <td className="p-2 align-top">
                        <select className={cellInput} value={r.category} onChange={(e) => updateRow(r.key, { category: e.target.value as ExtractedScheduleRow['category'] })}>
                          {SCHEDULE_CATEGORIES.map((c) => (
                            <option key={c} value={c}>{catLabel(c)}</option>
                          ))}
                        </select>
                      </td>
                      <td className="p-2 align-top">
                        <select
                          className={`${cellInput} border ${scopeBadge(r.scope)}`}
                          value={r.scope}
                          onChange={(e) => updateRow(r.key, { scope: e.target.value as ScheduleScope })}
                        >
                          {SCHEDULE_SCOPES.map((s) => (
                            <option key={s} value={s}>{scopeLabel(s)}</option>
                          ))}
                        </select>
                      </td>
                      <td className="p-2 align-top">
                        <select className={cellInput} value={r.study_form} onChange={(e) => updateRow(r.key, { study_form: e.target.value as ExtractedScheduleRow['study_form'] })}>
                          {STUDY_FORMS.map((f) => (
                            <option key={f} value={f}>{formLabel(f)}</option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>
          )}

          <div className="flex flex-wrap justify-end gap-2">
            <button onClick={() => { setPreview(null); setRows([]); }} className="px-5 py-3 rounded-2xl font-bold text-stone-500 hover:bg-stone-100 transition">
              {t.discard}
            </button>
            <button
              onClick={runImport}
              disabled={!selectedCount || importMutation.isPending}
              className="bg-green-600 text-white px-6 py-3 rounded-2xl font-black flex items-center gap-2 hover:bg-green-500 disabled:opacity-50 transition shadow-lg shadow-green-900/20"
            >
              {importMutation.isPending ? <Loader2 className="animate-spin" size={18} /> : <Save size={18} />}
              {String(t.saveSelected || 'Uložit ({count})').replace('{count}', String(selectedCount))}
            </button>
          </div>
        </div>
      )}

      {isAdding && !readOnly && (
        <div className="bg-white p-8 rounded-[2.5rem] border shadow-xl animate-in fade-in slide-in-from-top-4 duration-300">
          <div className="grid md:grid-cols-2 gap-6">
            <div>
              <label className={labelCls}>Název události (CZ)</label>
              <input type="text" value={formData.title} onChange={(e) => setFormData({ ...formData, title: e.target.value })} className={inputCls} placeholder="Např. Zkouškové období zimní semestr" />
            </div>
            <div>
              <label className={labelCls}>Event Title (EN)</label>
              <input type="text" value={formData.title_en} onChange={(e) => setFormData({ ...formData, title_en: e.target.value })} className={inputCls} placeholder="e.g. Winter Semester Exam Period" />
            </div>
            <div>
              <label className={labelCls}>Začátek</label>
              <input type="date" value={formData.start_date} onChange={(e) => setFormData({ ...formData, start_date: e.target.value })} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Konec (nepovinné)</label>
              <input type="date" value={formData.end_date} onChange={(e) => setFormData({ ...formData, end_date: e.target.value })} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>{t.colCategory || 'Kategorie'}</label>
              <select value={formData.category} onChange={(e) => setFormData({ ...formData, category: e.target.value })} className={`${inputCls} appearance-none`}>
                {SCHEDULE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{catLabel(c)}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>{sd.scopeLabel || 'Působnost'}</label>
              <select value={formData.scope} onChange={(e) => setFormData({ ...formData, scope: e.target.value })} className={`${inputCls} appearance-none`}>
                {SCHEDULE_SCOPES.map((s) => (
                  <option key={s} value={s}>{scopeLabel(s)}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>{sd.studyFormLabel || 'Forma studia'}</label>
              <select value={formData.study_form} onChange={(e) => setFormData({ ...formData, study_form: e.target.value })} className={`${inputCls} appearance-none`}>
                {STUDY_FORMS.map((f) => (
                  <option key={f} value={f}>{formLabel(f)}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>{sd.locationLabel || 'Místo / Místnosti'}</label>
              <input type="text" value={formData.location} onChange={(e) => setFormData({ ...formData, location: e.target.value })} className={inputCls} placeholder={sd.locationPlaceholder || 'Např. Aula, A IV, cvič. FAPPZ'} />
            </div>
            <div>
              <label className={labelCls}>{sd.yearLabel || 'Akademický rok'}</label>
              <input type="text" value={formData.academic_year} onChange={(e) => setFormData({ ...formData, academic_year: e.target.value })} className={inputCls} placeholder="2026/2027" />
            </div>
            <div className="md:col-span-2 flex items-end">
              <button
                onClick={() => saveMutation.mutate(formData)}
                disabled={!formData.title || !formData.start_date}
                className="w-full bg-green-600 text-white py-3 rounded-xl font-black uppercase tracking-widest hover:bg-green-500 disabled:opacity-50 transition shadow-lg shadow-green-900/20 flex items-center justify-center gap-2"
              >
                {saveMutation.isPending ? <Loader2 className="animate-spin" size={18} /> : <Save size={18} />}
                {editingItem ? 'Aktualizovat termín' : 'Uložit termín'}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="bg-white rounded-[2.5rem] border shadow-sm overflow-hidden">
        <div className="flex flex-wrap gap-2 p-4 border-b border-stone-100">
          {['', ...SCHEDULE_SCOPES].map((s) => (
            <button
              key={s || 'all'}
              onClick={() => setScopeFilter(s)}
              className={`px-3 py-1.5 rounded-full text-[11px] font-black uppercase tracking-wider border transition ${
                scopeFilter === s ? 'bg-green-600 text-white border-green-600' : 'bg-white text-stone-500 border-stone-200 hover:border-green-300'
              }`}
            >
              {s ? scopeLabel(s) : t.filterAll || 'Vše'}
            </button>
          ))}
          {!readOnly && (
            <div className="ml-auto flex flex-wrap items-center gap-2">
              {checked.size > 0 && (
                <button
                  onClick={confirmDeleteSelected}
                  disabled={bulkDeleteMutation.isPending}
                  className="px-3 py-1.5 rounded-full text-[11px] font-black uppercase tracking-wider bg-red-600 text-white hover:bg-red-500 transition flex items-center gap-1"
                >
                  <Trash2 size={14} />
                  {String(t.deleteSelected || 'Smazat vybrané ({count})').replace('{count}', String(checked.size))}
                </button>
              )}
              {sources.length > 0 && (
                <>
                  <select
                    value={sourceToDelete}
                    onChange={(e) => setSourceToDelete(e.target.value)}
                    className="bg-white border border-stone-200 rounded-full px-3 py-1.5 text-[11px] font-bold text-stone-600 max-w-[220px]"
                  >
                    <option value="">{t.deleteBySource || 'Smazat vše ze souboru…'}</option>
                    {sources.map(([src, n]) => (
                      <option key={src} value={src}>{`${src} (${n})`}</option>
                    ))}
                  </select>
                  <button
                    onClick={() => confirmDeleteSource(sourceToDelete)}
                    disabled={!sourceToDelete || bulkDeleteMutation.isPending}
                    className="p-2 rounded-full border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-40 transition"
                    aria-label={t.deleteBySource}
                  >
                    {bulkDeleteMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                  </button>
                </>
              )}
            </div>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-stone-50 border-b border-stone-100">
                {!readOnly && (
                  <th className="pl-6 py-4 w-8">
                    <input
                      type="checkbox"
                      checked={filtered.length > 0 && filtered.every((f) => checked.has(f.id))}
                      onChange={(e) => setChecked(e.target.checked ? new Set(filtered.map((f) => f.id)) : new Set())}
                      aria-label={t.selectAll}
                    />
                  </th>
                )}
                {[t.colDate || 'Datum', t.colEvent || 'Událost', t.colScope || 'Působnost', t.colCategory || 'Kategorie'].map((h: string) => (
                  <th key={h} className="px-6 py-4 text-[10px] font-black uppercase tracking-widest text-stone-400">{h}</th>
                ))}
                <th className="px-6 py-4 text-[10px] font-black uppercase tracking-widest text-stone-400 text-right">{t.colActions || 'Akce'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-50">
              {filtered.map((item) => (
                <tr key={item.id} className={`hover:bg-stone-50/50 transition ${checked.has(item.id) ? 'bg-red-50/40' : ''}`}>
                  {!readOnly && (
                    <td className="pl-6 py-4">
                      <input type="checkbox" checked={checked.has(item.id)} onChange={() => toggleChecked(item.id)} />
                    </td>
                  )}
                  <td className="px-6 py-4 text-sm font-medium text-stone-500 whitespace-nowrap">
                    {fmt(item.start_date, lang)}
                    {item.end_date && ` – ${fmt(item.end_date, lang)}`}
                  </td>
                  <td className="px-6 py-4">
                    <div className="font-bold text-stone-900">{item.title}</div>
                    {item.title_en && <div className="text-[10px] text-stone-400 italic">EN: {item.title_en}</div>}
                    {item.location && <div className="text-[11px] text-stone-500">📍 {item.location}</div>}
                    {item.source_document && <div className="text-[10px] text-stone-300">{item.source_document}</div>}
                  </td>
                  <td className="px-6 py-4">
                    <span className={`text-[10px] font-black uppercase tracking-widest px-2 py-1 rounded-md border ${scopeBadge(item.scope)}`}>{scopeLabel(item.scope)}</span>
                    {item.study_form && item.study_form !== 'all' && <div className="text-[10px] text-stone-400 mt-1">{formLabel(item.study_form)}</div>}
                  </td>
                  <td className="px-6 py-4">
                    <span
                      className={`text-[10px] font-black uppercase tracking-widest px-2 py-1 rounded-md ${
                        item.category === 'exam' || item.category === 'state_exam'
                          ? 'bg-red-50 text-red-600'
                          : item.category === 'holiday'
                            ? 'bg-blue-50 text-blue-600'
                            : item.category === 'deadline' || item.category === 'admission'
                              ? 'bg-amber-50 text-amber-600'
                              : item.category === 'teaching'
                                ? 'bg-green-50 text-green-700'
                                : 'bg-stone-100 text-stone-400'
                      }`}
                    >
                      {catLabel(item.category)}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-right">
                    {!readOnly && (
                      <div className="flex items-center justify-end gap-2">
                        <button onClick={() => handleEdit(item)} className="p-2 text-stone-300 hover:text-stone-900 transition">
                          <Edit2 size={18} />
                        </button>
                        <button onClick={() => deleteItem(item.id)} className="p-2 text-stone-300 hover:text-red-600 transition">
                          <Trash2 size={18} />
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <ConfirmModal isOpen={modalOpen} onClose={() => setModalOpen(false)} onConfirm={modalConfig.onConfirm} title={modalConfig.title} message={modalConfig.message} />
    </div>
  );
}
