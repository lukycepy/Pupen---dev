'use client';

import { displayName, isRealName } from '@/lib/real-name';
import React, { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Plus, Search, Trash2, UserCog } from 'lucide-react';
import Dialog from '@/app/components/ui/Dialog';
import { dangerButtonClass, inputClass, labelClass, primaryButtonClass, secondaryButtonClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authFetch, authFetchBlob } from '@/lib/auth-fetch';
import Notice from '@/app/components/ui/Notice';
import { formatDate } from '@/lib/content';
import { fmt } from '@/lib/format';
import { MEMBERSHIP_STATUSES, type MembershipStatus } from '@/lib/members';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { EditorCard, SelectField, StatusPill, TextArea } from './editor';
import { LoadError, Loading, formatDateTime } from './shared';

type Row = {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  faculty: string | null;
  study_program: string | null;
  study_year: number | null;
  status: MembershipStatus;
  member_since: string | null;
  member_position: string | null;
  paused_until: string | null;
  skills: string[];
  tshirt_size: string | null;
  dietary: string | null;
  last_sign_in_at: string | null;
  stale: boolean;
  is_active: boolean;
  end_requested_at: string | null;
  end_reason: string | null;
};
type Registry = { items: Row[]; total: number; page: number; pageSize: number; canEdit: boolean };
type Details = { note: string; noteUpdatedAt: string | null; history: { id: string; position: string; start_date: string; end_date: string | null }[]; consents: { document_type: string; document_version: string; accepted_at: string }[] };

const TONE: Record<MembershipStatus, 'neutral' | 'green' | 'amber' | 'red'> = { applicant: 'amber', member: 'green', paused: 'amber', inactive: 'neutral', alumni: 'neutral', ended: 'red' };

/** Evidence členů (MEM-002/005/038/043/051/052/053/054, SEC-029): seznam, hromadné akce, detail s poznámkou a historií, export. */
export default function MemberRegistry({ canEdit }: { canEdit: boolean }) {
  const dict = useDictionary();
  const lang = useLang();
  const t = dict.admin.members.registry;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<MembershipStatus | ''>('');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkStatus, setBulkStatus] = useState<MembershipStatus | ''>('');
  const [bulkPosition, setBulkPosition] = useState('');
  const [detail, setDetail] = useState<Row | null>(null);
  const [exporting, setExporting] = useState(false);
  const key = ['admin', 'member-registry', status, q, page];
  const query = useQuery({ queryKey: key, queryFn: () => authFetch<Registry>(`/api/admin/members/registry?page=${page}${status ? `&status=${status}` : ''}${q ? `&q=${encodeURIComponent(q)}` : ''}`) });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['admin', 'member-registry'] });

  const bulk = useMutation({
    mutationFn: () => authFetch<{ changed: number }>('/api/admin/members/bulk', { method: 'POST', body: JSON.stringify({ ids: [...selected], ...(bulkStatus ? { status: bulkStatus } : {}), ...(bulkPosition.trim() ? { member_position: bulkPosition.trim() } : {}) }) }),
    onSuccess: (r) => {
      showToast(fmt(t.bulkDone, { count: r.changed }), 'success');
      setSelected(new Set());
      setBulkStatus('');
      setBulkPosition('');
      refresh();
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });

  const exportAttendance = async (format: 'csv' | 'xlsx') => {
    setExporting(true);
    try {
      const blob = await authFetchBlob(`/api/admin/members/attendance-export?format=${format}`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `prezencni-listina-${new Date().toISOString().slice(0, 10)}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      showToast(errorMessage(e), 'error');
    } finally {
      setExporting(false);
    }
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      const blob = await authFetchBlob('/api/admin/members/export');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `clenove-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast(t.exported, 'success');
    } catch (e) {
      showToast(errorMessage(e), 'error');
    } finally {
      setExporting(false);
    }
  };

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <EditorCard
      title={t.title}
      hint={t.hint}
      actions={
        <>
          {canEdit ? (
            <button type="button" className={smallButtonClass} disabled={exporting} onClick={() => void exportCsv()}>
              <Download size={14} aria-hidden="true" />
              {t.export}
            </button>
          ) : null}
          <button type="button" className={smallButtonClass} disabled={exporting} onClick={() => void exportAttendance('csv')}>{t.attendanceCsv}</button>
          <button type="button" className={smallButtonClass} disabled={exporting} onClick={() => void exportAttendance('xlsx')}>{t.attendanceXlsx}</button>
        </>
      }
    >
      <form
        className="grid gap-3 md:grid-cols-[16rem_1fr_auto] md:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          setQ(search.trim());
          setPage(1);
        }}
      >
        <SelectField<MembershipStatus | ''>
          label={t.filterStatus}
          value={status}
          onChange={(v) => {
            setStatus(v);
            setPage(1);
          }}
          options={[{ value: '', label: t.all }, ...MEMBERSHIP_STATUSES.map((s) => ({ value: s as MembershipStatus | '', label: t.statuses[s] }))]}
        />
        <div>
          <label htmlFor="registry-search" className={labelClass}>
            {t.search}
          </label>
          <input id="registry-search" type="search" value={search} onChange={(e) => setSearch(e.target.value)} className={inputClass} maxLength={100} />
        </div>
        <button type="submit" className={secondaryButtonClass}>
          <Search size={14} aria-hidden="true" />
          {t.searchButton}
        </button>
      </form>

      {canEdit && selected.size > 0 ? (
        <div className="space-y-3 rounded-2xl border-2 border-green-600 p-4 dark:border-green-500">
          <p className="text-sm font-bold text-black dark:text-white">{fmt(t.selected, { count: selected.size })}</p>
          <div className="grid gap-3 md:grid-cols-[14rem_1fr_auto] md:items-end">
            <SelectField<MembershipStatus | ''> label={t.bulkStatus} value={bulkStatus} onChange={setBulkStatus} options={[{ value: '', label: t.noChange }, ...MEMBERSHIP_STATUSES.map((s) => ({ value: s as MembershipStatus | '', label: t.statuses[s] }))]} />
            <div>
              <label htmlFor="bulk-position" className={labelClass}>
                {t.bulkPosition}
              </label>
              <input id="bulk-position" value={bulkPosition} maxLength={80} onChange={(e) => setBulkPosition(e.target.value)} className={inputClass} placeholder={t.bulkPositionHint} />
            </div>
            <button type="button" className={primaryButtonClass} disabled={bulk.isPending || (!bulkStatus && !bulkPosition.trim())} onClick={() => bulk.mutate()}>
              {t.apply}
            </button>
          </div>
        </div>
      ) : null}

      {query.isPending ? <Loading /> : query.isError ? <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} /> : query.data.items.length === 0 ? (
        <p className="text-sm font-medium text-stone-500 dark:text-stone-400">{t.empty}</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[56rem] text-left text-sm">
              <thead>
                <tr className="border-b-2 border-black text-[11px] font-black uppercase tracking-[0.12em] text-stone-600 dark:border-white dark:text-stone-300">
                  {canEdit ? <th scope="col" className="w-8 py-2 pr-2"><span className="sr-only">{t.select}</span></th> : null}
                  <th scope="col" className="py-2 pr-4">{t.colName}</th>
                  <th scope="col" className="py-2 pr-4">{t.colStatus}</th>
                  <th scope="col" className="py-2 pr-4">{t.colStudy}</th>
                  <th scope="col" className="py-2 pr-4">{t.colLastLogin}</th>
                  <th scope="col" className="py-2"><span className="sr-only">{t.colActions}</span></th>
                </tr>
              </thead>
              <tbody>
                {query.data.items.map((r) => (
                  <tr key={r.id} className="border-b border-stone-200 align-top last:border-0 dark:border-stone-800">
                    {canEdit ? (
                      <td className="py-3 pr-2">
                        <input type="checkbox" checked={selected.has(r.id)} onChange={() => toggle(r.id)} aria-label={fmt(t.selectRow, { name: r.full_name || r.email })} className="h-4 w-4 accent-green-600" />
                      </td>
                    ) : null}
                    <td className="py-3 pr-4">
                      <p className="font-bold text-black dark:text-white">{displayName(r)}</p>
                      <p className="text-xs text-stone-600 dark:text-stone-400">
                        {r.email}
                        {r.phone ? ` · ${r.phone}` : ''}
                      </p>
                      {r.member_position ? <p className="text-xs font-black uppercase tracking-[0.1em] text-green-700 dark:text-green-400">{r.member_position}</p> : null}
                    </td>
                    <td className="py-3 pr-4">
                      <StatusPill tone={TONE[r.status]}>{t.statuses[r.status]}</StatusPill>
                      {r.end_requested_at ? <p className="mt-1"><StatusPill tone="red">{t.endRequested}</StatusPill></p> : null}
                      {r.status === 'paused' && r.paused_until ? <p className="mt-1 text-xs text-stone-600 dark:text-stone-400">{fmt(t.pausedUntil, { date: formatDate(r.paused_until, lang) })}</p> : null}
                    </td>
                    <td className="py-3 pr-4 text-stone-700 dark:text-stone-300">
                      {[r.faculty, r.study_program, r.study_year ? fmt(t.year, { year: r.study_year }) : null].filter(Boolean).join(' · ') || '–'}
                      {r.skills.length ? <p className="text-xs text-stone-500 dark:text-stone-400">{r.skills.join(', ')}</p> : null}
                    </td>
                    <td className="whitespace-nowrap py-3 pr-4 text-stone-700 dark:text-stone-300">
                      {r.last_sign_in_at ? formatDateTime(r.last_sign_in_at, lang) : t.never}
                      {r.stale ? <span className="ml-2"><StatusPill tone="amber">{t.stale}</StatusPill></span> : null}
                    </td>
                    <td className="py-3">
                      <button type="button" className={smallButtonClass} onClick={() => setDetail(r)}>
                        <UserCog size={14} aria-hidden="true" />
                        {t.detail}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {query.data.total > query.data.pageSize ? (
            <div className="flex items-center justify-between gap-3 text-sm font-bold text-black dark:text-white">
              <button type="button" className={smallButtonClass} disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>{t.prev}</button>
              <span>{fmt(t.pageOf, { page, pages: Math.ceil(query.data.total / query.data.pageSize) })}</span>
              <button type="button" className={smallButtonClass} disabled={page * query.data.pageSize >= query.data.total} onClick={() => setPage((p) => p + 1)}>{t.next}</button>
            </div>
          ) : null}
        </>
      )}

      {detail ? <MemberDetail row={detail} canEdit={canEdit} onClose={() => setDetail(null)} onChanged={refresh} /> : null}
    </EditorCard>
  );
}

function MemberDetail({ row, canEdit, onClose, onChanged }: { row: Row; canEdit: boolean; onClose: () => void; onChanged: () => void }) {
  const dict = useDictionary();
  const lang = useLang();
  const t = dict.admin.members.registry;
  const id = useId();
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const detailsKey = ['admin', 'member-details', row.id];
  const query = useQuery({ queryKey: detailsKey, queryFn: () => authFetch<Details>(`/api/admin/members/${row.id}/details`) });
  const [fullName, setFullName] = useState(row.full_name ?? '');
  const [phone, setPhone] = useState(row.phone ?? '');
  const saveIdentity = useMutation({
    mutationFn: () => authFetch(`/api/admin/members/${row.id}/identity`, { method: 'PATCH', body: JSON.stringify({ full_name: fullName.trim(), phone: phone.trim() }) }),
    onSuccess: () => {
      showToast(t.identitySaved, 'success');
      onChanged();
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  const [status, setStatus] = useState<MembershipStatus>(row.status);
  const [position, setPosition] = useState(row.member_position ?? '');
  const [since, setSince] = useState(row.member_since ?? '');
  const [pausedUntil, setPausedUntil] = useState(row.paused_until ?? '');
  const [note, setNote] = useState<string | null>(null);
  const [hPosition, setHPosition] = useState('');
  const [hStart, setHStart] = useState('');
  const [hEnd, setHEnd] = useState('');
  const currentNote = note ?? query.data?.note ?? '';

  const save = useMutation({
    mutationFn: () => authFetch(`/api/admin/members/${row.id}`, { method: 'PATCH', body: JSON.stringify({ status, member_since: since || null, member_position: position.trim() || null, paused_until: status === 'paused' ? pausedUntil || null : null }) }),
    onSuccess: () => {
      showToast(t.saved, 'success');
      onChanged();
      void queryClient.invalidateQueries({ queryKey: detailsKey });
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  const saveNote = useMutation({
    mutationFn: () => authFetch(`/api/admin/members/${row.id}/details`, { method: 'PATCH', body: JSON.stringify({ note: currentNote }) }),
    onSuccess: () => showToast(t.noteSaved, 'success'),
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  const addHistory = useMutation({
    mutationFn: () => authFetch(`/api/admin/members/${row.id}/history`, { method: 'POST', body: JSON.stringify({ position: hPosition.trim(), start_date: hStart, end_date: hEnd || null }) }),
    onSuccess: () => {
      setHPosition('');
      setHStart('');
      setHEnd('');
      void queryClient.invalidateQueries({ queryKey: detailsKey });
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  const removeHistory = useMutation({
    mutationFn: (itemId: string) => authFetch(`/api/admin/members/${row.id}/history?itemId=${itemId}`, { method: 'DELETE' }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: detailsKey }),
    onError: (e) => showToast(errorMessage(e), 'error'),
  });

  return (
    <Dialog open onClose={onClose} labelledBy={`${id}-title`}>
      <div className="space-y-5 p-6">
        <h2 id={`${id}-title`} className="text-lg font-extrabold text-black dark:text-white">
          {row.full_name || row.email}
        </h2>
        <dl className="grid gap-2 text-sm text-stone-700 sm:grid-cols-2 dark:text-stone-300">
          {row.tshirt_size ? <div><dt className={labelClass}>{t.tshirt}</dt><dd className="font-bold">{row.tshirt_size}</dd></div> : null}
          {row.dietary ? <div><dt className={labelClass}>{t.dietary}</dt><dd className="font-bold">{row.dietary}</dd></div> : null}
        </dl>

        {canEdit ? (
          <form
            className="grid gap-3 rounded-2xl border-2 border-black p-4 sm:grid-cols-2 dark:border-white"
            onSubmit={(e) => {
              e.preventDefault();
              if (!isRealName(fullName)) return showToast(t.identityInvalid, 'error');
              saveIdentity.mutate();
            }}
          >
            <p className="text-xs font-black uppercase tracking-[0.12em] text-black sm:col-span-2 dark:text-white">{t.identityTitle}</p>
            <label className={labelClass}>{t.identityName}<input className={inputClass} value={fullName} maxLength={120} onChange={(e) => setFullName(e.target.value)} autoComplete="off" /></label>
            <label className={labelClass}>{t.identityPhone}<input className={inputClass} type="tel" value={phone} maxLength={30} onChange={(e) => setPhone(e.target.value)} autoComplete="off" /></label>
            <div className="sm:col-span-2"><button type="submit" className={smallButtonClass} disabled={saveIdentity.isPending}>{t.identitySave}</button></div>
          </form>
        ) : null}

        {row.end_requested_at ? (
          <Notice tone="error">
            <p className="font-bold">{fmt(t.endRequestedOn, { date: formatDate(row.end_requested_at, lang) })}</p>
            {row.end_reason ? <p className="mt-1 whitespace-pre-line">{row.end_reason}</p> : null}
            <p className="mt-2 text-xs font-bold uppercase tracking-[0.1em]">{t.offboardingTitle}</p>
            <ul className="mt-1 list-disc pl-5 text-sm">
              {t.offboardingItems.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </Notice>
        ) : null}

        <fieldset disabled={!canEdit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField<MembershipStatus> label={t.colStatus} value={status} onChange={setStatus} options={MEMBERSHIP_STATUSES.map((s) => ({ value: s, label: t.statuses[s] }))} />
            <div>
              <label htmlFor={`${id}-pos`} className={labelClass}>{t.position}</label>
              <input id={`${id}-pos`} value={position} maxLength={80} onChange={(e) => setPosition(e.target.value)} className={inputClass} disabled={status !== 'member'} />
            </div>
            <div>
              <label htmlFor={`${id}-since`} className={labelClass}>{t.since}</label>
              <input id={`${id}-since`} type="date" value={since} onChange={(e) => setSince(e.target.value)} className={inputClass} />
            </div>
            {status === 'paused' ? (
              <div>
                <label htmlFor={`${id}-pause`} className={labelClass}>{t.pauseUntilLabel}</label>
                <input id={`${id}-pause`} type="date" value={pausedUntil} onChange={(e) => setPausedUntil(e.target.value)} className={inputClass} />
              </div>
            ) : null}
          </div>
          <p className="text-xs font-medium text-stone-600 dark:text-stone-300">{t.votingRightHint}</p>
          {canEdit ? (
            <button type="button" className={primaryButtonClass} disabled={save.isPending} onClick={() => save.mutate()}>
              {t.save}
            </button>
          ) : null}
        </fieldset>

        {query.isPending ? <Loading /> : query.isError ? <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} /> : (
          <>
            <div className="space-y-2">
              <TextArea label={t.note} value={currentNote} rows={4} maxLength={4000} onChange={setNote} disabled={!canEdit} hint={t.noteHint} />
              {canEdit ? (
                <button type="button" className={secondaryButtonClass} disabled={saveNote.isPending} onClick={() => saveNote.mutate()}>
                  {t.saveNote}
                </button>
              ) : null}
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-black uppercase tracking-[0.12em] text-black dark:text-white">{t.historyTitle}</h3>
              {query.data.history.length === 0 ? <p className="text-sm font-medium text-stone-500 dark:text-stone-400">{t.historyEmpty}</p> : (
                <ul className="space-y-1 text-sm text-stone-700 dark:text-stone-300">
                  {query.data.history.map((h) => (
                    <li key={h.id} className="flex items-center justify-between gap-2">
                      <span>
                        <span className="font-bold text-black dark:text-white">{h.position}</span> · {formatDate(h.start_date, lang)} – {h.end_date ? formatDate(h.end_date, lang) : t.historyNow}
                      </span>
                      {canEdit ? (
                        <button type="button" className={dangerButtonClass} disabled={removeHistory.isPending} onClick={() => removeHistory.mutate(h.id)} aria-label={t.historyRemove}>
                          <Trash2 size={14} aria-hidden="true" />
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
              {canEdit ? (
                <div className="grid gap-2 sm:grid-cols-[1fr_9rem_9rem_auto] sm:items-end">
                  <div>
                    <label htmlFor={`${id}-hpos`} className={labelClass}>{t.position}</label>
                    <input id={`${id}-hpos`} value={hPosition} maxLength={80} onChange={(e) => setHPosition(e.target.value)} className={inputClass} />
                  </div>
                  <div>
                    <label htmlFor={`${id}-hstart`} className={labelClass}>{t.historyFrom}</label>
                    <input id={`${id}-hstart`} type="date" value={hStart} onChange={(e) => setHStart(e.target.value)} className={inputClass} />
                  </div>
                  <div>
                    <label htmlFor={`${id}-hend`} className={labelClass}>{t.historyTo}</label>
                    <input id={`${id}-hend`} type="date" value={hEnd} onChange={(e) => setHEnd(e.target.value)} className={inputClass} />
                  </div>
                  <button type="button" className={smallButtonClass} disabled={!hPosition.trim() || !hStart || addHistory.isPending} onClick={() => addHistory.mutate()}>
                    <Plus size={14} aria-hidden="true" />
                    {t.historyAdd}
                  </button>
                </div>
              ) : null}
            </div>

            <div className="space-y-1">
              <h3 className="text-xs font-black uppercase tracking-[0.12em] text-black dark:text-white">{t.consentsTitle}</h3>
              {query.data.consents.length === 0 ? <p className="text-sm font-medium text-stone-500 dark:text-stone-400">{t.consentsEmpty}</p> : (
                <ul className="text-sm text-stone-700 dark:text-stone-300">
                  {query.data.consents.map((c) => (
                    <li key={`${c.document_type}-${c.document_version}`}>
                      {t.consentTypes[c.document_type === 'bylaws' ? 'bylaws' : 'privacy_policy']} {c.document_version} · {formatDateTime(c.accepted_at, lang)}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
        <button type="button" className={secondaryButtonClass} onClick={onClose}>
          {t.close}
        </button>
      </div>
    </Dialog>
  );
}
