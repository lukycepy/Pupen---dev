'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Pencil, Plus, QrCode, Trash2, Users, X } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import ConfirmModal from '@/app/components/ConfirmModal';
import Dialog from '@/app/components/ui/Dialog';
import { authJson } from '@/lib/http/auth-fetch';
import AdminModuleHeader from './ui/AdminModuleHeader';
import AdminPanel from './ui/AdminPanel';
import PersonPicker from './PersonPicker';

type Person = { id: string; name: string; email: string | null };
type EventListRow = { id: string; title: string; date: string | null; shift_count: number; staff_count: number };
type Assignment = { id: string; user_id: string; status: string; assigned_by_email: string | null; person: Person | null; swap: { id: string; note: string | null; to_person: Person | null } | null };
type Shift = {
  id: string; title: string; description: string | null; starts_at: string; ends_at: string; capacity: number; role: 'organizer' | 'volunteer';
  grants_check_in: boolean; self_signup: boolean; project_id: string | null; taken: number; assignments: Assignment[];
};
type Staff = { id: string; user_id: string; role: string; can_check_in: boolean; source: string; person: Person | null; added_by_email: string | null };
type ProjectRef = { id: string; title: string; status: string; event_id: string | null; approved_count: number };
type Detail = { event: { id: string; title: string; date: string | null; location: string | null }; shifts: Shift[]; staff: Staff[]; projects: ProjectRef[] };

type ShiftDraft = { id?: string; title: string; description: string; starts_at: string; ends_at: string; capacity: number; role: 'organizer' | 'volunteer'; grants_check_in: boolean; self_signup: boolean; project_id: string };

const ASSIGNMENT_STATUSES = ['assigned', 'completed', 'no_show', 'cancelled'];
const input = 'w-full bg-stone-50 border border-stone-200 rounded-xl px-3 py-2 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-green-500';
const lbl = 'block text-[10px] font-black uppercase tracking-widest text-stone-400 mb-1';
const btn = 'inline-flex items-center gap-1 rounded-xl px-3 py-2 text-[10px] font-black uppercase tracking-widest border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-50';
const primary = 'inline-flex items-center gap-2 rounded-xl px-4 py-3 text-[10px] font-black uppercase tracking-widest bg-green-600 text-white hover:bg-green-700 disabled:opacity-50';

/** ISO → hodnota pro <input type="datetime-local"> v místním čase. */
function toLocalInput(iso: string | null | undefined) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function ShiftsTab({ lang, readOnly }: { lang: string; readOnly?: boolean }) {
  const t = useDictionary().adminShifts as Record<string, string>;
  const { showToast } = useToast();
  const qc = useQueryClient();
  const locale = lang === 'en' ? 'en-GB' : 'cs-CZ';
  const [eventId, setEventId] = useState('');
  const [draft, setDraft] = useState<ShiftDraft | null>(null);
  const [confirm, setConfirm] = useState<{ title: string; message: string; run: () => void } | null>(null);
  const [busy, setBusy] = useState(false);
  const [ignoreCapacity, setIgnoreCapacity] = useState(false);
  const [staffRole, setStaffRole] = useState<'organizer' | 'volunteer'>('volunteer');
  const [importProject, setImportProject] = useState('');

  const events = useQuery({ queryKey: ['admin_shift_events'], queryFn: () => authJson<{ events: EventListRow[] }>('/api/admin/shifts') });
  const detail = useQuery({
    queryKey: ['admin_shift_detail', eventId],
    enabled: !!eventId,
    queryFn: () => authJson<Detail>(`/api/admin/shifts?eventId=${encodeURIComponent(eventId)}`),
  });

  useEffect(() => {
    if (eventId || !events.data?.events.length) return;
    const now = Date.now() - 12 * 3600_000;
    const list = events.data.events;
    setEventId((list.find((e) => e.date && new Date(e.date).getTime() >= now) || list[list.length - 1]).id);
  }, [eventId, events.data]);

  const fmt = (iso: string) => new Date(iso).toLocaleString(locale, { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
  const err = (e: unknown) => {
    const code = e instanceof Error ? e.message : String(e);
    return t[`err_${code}`] || code;
  };
  const call = async (payload: Record<string, unknown>, okMsg?: string) => {
    setBusy(true);
    try {
      const res = await authJson<Record<string, unknown>>('/api/admin/shifts', { method: 'POST', json: payload });
      if (okMsg) showToast(okMsg, 'success');
      await Promise.all([qc.invalidateQueries({ queryKey: ['admin_shift_detail'] }), qc.invalidateQueries({ queryKey: ['admin_shift_events'] })]);
      return res;
    } catch (e) {
      showToast(err(e), 'error');
      throw e;
    } finally {
      setBusy(false);
    }
  };
  const importMsg = (r: Record<string, unknown>) => t.importedMsg.replace('{added}', String(r.added ?? 0)).replace('{updated}', String(r.updated ?? 0));

  const d = detail.data;
  const linkedProjects = useMemo(() => (d?.projects || []).filter((p) => p.event_id === eventId), [d?.projects, eventId]);

  const newDraft = (): ShiftDraft => {
    const base = d?.event.date ? new Date(d.event.date) : new Date();
    const end = new Date(base.getTime() + 2 * 3600_000);
    return { title: '', description: '', starts_at: toLocalInput(base.toISOString()), ends_at: toLocalInput(end.toISOString()), capacity: 2, role: 'volunteer', grants_check_in: false, self_signup: true, project_id: linkedProjects[0]?.id || '' };
  };

  const saveShift = async () => {
    if (!draft) return;
    const payload = {
      title: draft.title,
      description: draft.description,
      starts_at: new Date(draft.starts_at).toISOString(),
      ends_at: new Date(draft.ends_at).toISOString(),
      capacity: draft.capacity,
      role: draft.role,
      grants_check_in: draft.grants_check_in,
      self_signup: draft.self_signup,
      project_id: draft.project_id || null,
    };
    await call(draft.id ? { action: 'shift_update', id: draft.id, ...payload } : { action: 'shift_create', event_id: eventId, ...payload }, t.saved)
      .then(() => setDraft(null))
      .catch(() => {});
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <ConfirmModal
        isOpen={!!confirm}
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          const c = confirm;
          setConfirm(null);
          c?.run();
        }}
        title={confirm?.title || ''}
        message={confirm?.message || ''}
        confirmLabel={t.confirm}
        cancelLabel={t.cancel}
      />
      <AdminModuleHeader title={t.title} description={t.description} />

      <AdminPanel className="p-5">
        <label className="block">
          <span className={lbl}>{t.event}</span>
          <select className={input} value={eventId} onChange={(e) => setEventId(e.target.value)}>
            <option value="">{t.chooseEvent}</option>
            {(events.data?.events || []).map((e) => (
              <option key={e.id} value={e.id}>
                {e.date ? new Date(e.date).toLocaleDateString(locale) : '—'} · {e.title} ({t.shiftsCount}: {e.shift_count}, {t.staffCount}: {e.staff_count})
              </option>
            ))}
          </select>
        </label>
        {events.error ? <div className="mt-2 text-sm font-bold text-red-600">{err(events.error)}</div> : null}
      </AdminPanel>

      {!eventId ? null : detail.isLoading ? (
        <div className="py-16 flex justify-center"><Loader2 className="animate-spin text-stone-300" /></div>
      ) : detail.error ? (
        <AdminPanel className="p-6 text-sm font-bold text-red-600">{err(detail.error)}</AdminPanel>
      ) : d ? (
        <>
          {/* Směny */}
          <AdminPanel className="p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="text-lg font-black text-stone-900 dark:text-white">{t.shiftsTitle}</div>
                <div className="text-xs font-medium text-stone-500">{t.shiftsHint}</div>
              </div>
              {!readOnly ? (
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1 text-xs font-bold text-stone-500"><input type="checkbox" checked={ignoreCapacity} onChange={(e) => setIgnoreCapacity(e.target.checked)} />{t.ignoreCapacity}</label>
                  <button type="button" className={primary} onClick={() => setDraft(newDraft())}><Plus size={14} />{t.newShift}</button>
                </div>
              ) : null}
            </div>

            {d.shifts.length === 0 ? <div className="text-xs font-bold uppercase text-stone-400">{t.noShifts}</div> : null}
            {d.shifts.map((s) => {
              const active = s.assignments.filter((a) => a.status === 'assigned' || a.status === 'completed');
              const inactive = s.assignments.filter((a) => !(a.status === 'assigned' || a.status === 'completed'));
              return (
                <div key={s.id} className="rounded-2xl border border-stone-100 bg-stone-50 p-4 dark:bg-stone-950 dark:border-stone-800">
                  <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
                    <div>
                      <div className="font-black text-stone-900 dark:text-white">{s.title}</div>
                      <div className="text-xs font-bold text-stone-500">{fmt(s.starts_at)} – {fmt(s.ends_at)} · {t.capacity}: <span className={s.taken >= s.capacity ? 'text-green-700' : 'text-amber-700'}>{s.taken}/{s.capacity}</span></div>
                      <div className="mt-1 flex flex-wrap gap-1 text-[10px] font-black uppercase">
                        <span className="rounded-lg bg-white px-2 py-0.5 text-stone-600">{t[`role_${s.role}`]}</span>
                        {s.grants_check_in ? <span className="rounded-lg bg-green-100 px-2 py-0.5 text-green-800"><QrCode size={10} className="inline" /> {t.grantsCheckIn}</span> : null}
                        {!s.self_signup ? <span className="rounded-lg bg-stone-200 px-2 py-0.5 text-stone-700">{t.adminOnly}</span> : null}
                        {s.project_id ? <span className="rounded-lg bg-sky-100 px-2 py-0.5 text-sky-800">{d.projects.find((p) => p.id === s.project_id)?.title || t.project}</span> : null}
                      </div>
                      {s.description ? <div className="mt-1 text-xs text-stone-500">{s.description}</div> : null}
                    </div>
                    {!readOnly ? (
                      <div className="flex flex-wrap gap-1">
                        <button type="button" className={btn} disabled={busy || !active.length} title={t.toStaffHint} onClick={() => call({ action: 'staff_import_shifts', eventId, shiftId: s.id }).then((r) => showToast(importMsg(r), 'success')).catch(() => {})}><QrCode size={12} />{t.toStaff}</button>
                        <button type="button" className={btn} onClick={() => setDraft({ id: s.id, title: s.title, description: s.description || '', starts_at: toLocalInput(s.starts_at), ends_at: toLocalInput(s.ends_at), capacity: s.capacity, role: s.role, grants_check_in: s.grants_check_in, self_signup: s.self_signup, project_id: s.project_id || '' })} aria-label={t.edit}><Pencil size={12} /></button>
                        <button type="button" className={`${btn} !text-red-600`} onClick={() => setConfirm({ title: s.title, message: t.deleteShiftConfirm, run: () => call({ action: 'shift_delete', id: s.id }, t.deleted).catch(() => {}) })} aria-label={t.delete}><Trash2 size={12} /></button>
                      </div>
                    ) : null}
                  </div>

                  <ul className="mt-3 space-y-1">
                    {[...active, ...inactive].map((a) => (
                      <li key={a.id} className={`flex flex-wrap items-center gap-2 rounded-xl bg-white px-3 py-2 text-sm dark:bg-black ${inactive.includes(a) ? 'opacity-50' : ''}`}>
                        <span className="font-bold text-stone-800 dark:text-stone-100">{a.person?.name || '—'}</span>
                        <span className="text-xs text-stone-400">{a.person?.email}</span>
                        {a.swap ? (
                          <span className="rounded-lg bg-amber-100 px-2 py-0.5 text-[10px] font-black uppercase text-amber-800">
                            {t.onExchange}{a.swap.to_person ? ` → ${a.swap.to_person.name}` : ''}
                          </span>
                        ) : null}
                        <span className="flex-1" />
                        {!readOnly ? (
                          <>
                            {a.swap ? <button type="button" className={btn} disabled={busy} onClick={() => call({ action: 'swap_cancel', swapId: a.swap!.id }, t.saved).catch(() => {})}>{t.cancelSwap}</button> : null}
                            <select aria-label={t.assignmentStatus} value={a.status} disabled={busy || a.status === 'transferred'} className="rounded-xl border border-stone-200 bg-white px-2 py-1 text-xs font-bold"
                              onChange={(e) => call({ action: 'assignment_status', assignmentId: a.id, status: e.target.value }, t.saved).catch(() => {})}>
                              {(a.status === 'transferred' ? ['transferred'] : ASSIGNMENT_STATUSES).map((st) => <option key={st} value={st}>{t[`astatus_${st}`] || st}</option>)}
                            </select>
                          </>
                        ) : (
                          <span className="text-xs font-bold text-stone-500">{t[`astatus_${a.status}`] || a.status}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                  {!readOnly ? (
                    <div className="mt-2 max-w-md">
                      <PersonPicker placeholder={t.assignPerson} disabled={busy} onPick={(u) => call({ action: 'assign', shiftId: s.id, userId: u.id, ignoreCapacity }, t.assigned).catch(() => {})} />
                    </div>
                  ) : null}
                </div>
              );
            })}
          </AdminPanel>

          {/* Tým akce / odbavení */}
          <AdminPanel className="p-5 space-y-4">
            <div>
              <div className="text-lg font-black text-stone-900 dark:text-white flex items-center gap-2"><Users size={18} />{t.staffTitle}</div>
              <div className="text-xs font-medium text-stone-500">{t.staffHint}</div>
            </div>
            {!readOnly ? (
              <div className="grid gap-3 lg:grid-cols-3">
                <div className="rounded-2xl bg-stone-50 p-3 space-y-2">
                  <div className={lbl}>{t.addStaff}</div>
                  <select aria-label={t.role} className={input} value={staffRole} onChange={(e) => setStaffRole(e.target.value as 'organizer' | 'volunteer')}>
                    <option value="volunteer">{t.role_volunteer}</option>
                    <option value="organizer">{t.role_organizer}</option>
                  </select>
                  <PersonPicker placeholder={t.searchMember} disabled={busy} onPick={(u) => call({ action: 'staff_add', eventId, userId: u.id, role: staffRole, canCheckIn: true }, t.staffAdded).catch(() => {})} />
                </div>
                <div className="rounded-2xl bg-stone-50 p-3 space-y-2">
                  <div className={lbl}>{t.importProject}</div>
                  <select aria-label={t.project} className={input} value={importProject} onChange={(e) => setImportProject(e.target.value)}>
                    <option value="">{t.chooseProject}</option>
                    {[...linkedProjects, ...d.projects.filter((p) => p.event_id !== eventId)].map((p) => (
                      <option key={p.id} value={p.id}>{p.event_id === eventId ? '★ ' : ''}{p.title} ({p.approved_count})</option>
                    ))}
                  </select>
                  <button type="button" className={btn} disabled={busy || !importProject} onClick={() => call({ action: 'staff_import_project', eventId, projectId: importProject }).then((r) => showToast(importMsg(r), 'success')).catch(() => {})}>
                    <QrCode size={12} />{t.importApproved}
                  </button>
                </div>
                <div className="rounded-2xl bg-stone-50 p-3 space-y-2">
                  <div className={lbl}>{t.importShifts}</div>
                  <p className="text-xs text-stone-500">{t.importShiftsHint}</p>
                  <button type="button" className={btn} disabled={busy || !d.shifts.length} onClick={() => call({ action: 'staff_import_shifts', eventId }).then((r) => showToast(importMsg(r), 'success')).catch(() => {})}>
                    <QrCode size={12} />{t.importAllShifts}
                  </button>
                </div>
              </div>
            ) : null}

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-[10px] uppercase tracking-widest text-stone-400"><th className="py-2">{t.person}</th><th>{t.role}</th><th>{t.checkIn}</th><th>{t.source}</th><th /></tr></thead>
                <tbody>
                  {d.staff.map((s) => (
                    <tr key={s.id} className="border-t border-stone-100">
                      <td className="py-2 pr-3"><div className="font-bold">{s.person?.name || '—'}</div><div className="text-xs text-stone-400">{s.person?.email}</div></td>
                      <td className="py-2 pr-3">
                        {!readOnly ? (
                          <select aria-label={t.role} value={s.role} disabled={busy} className="rounded-xl border border-stone-200 bg-white px-2 py-1 text-xs font-bold" onChange={(e) => call({ action: 'staff_update', id: s.id, role: e.target.value }).catch(() => {})}>
                            <option value="volunteer">{t.role_volunteer}</option>
                            <option value="organizer">{t.role_organizer}</option>
                          </select>
                        ) : t[`role_${s.role}`]}
                      </td>
                      <td className="py-2 pr-3">
                        <label className="inline-flex items-center gap-1 text-xs font-bold">
                          <input type="checkbox" checked={s.can_check_in} disabled={readOnly || busy} onChange={(e) => call({ action: 'staff_update', id: s.id, can_check_in: e.target.checked }).catch(() => {})} />
                          {s.can_check_in ? t.yes : t.no}
                        </label>
                      </td>
                      <td className="py-2 pr-3 text-xs text-stone-500">{t[`source_${s.source}`] || s.source}</td>
                      <td className="py-2 text-right">
                        {!readOnly ? <button type="button" className={`${btn} !text-red-600`} disabled={busy} onClick={() => setConfirm({ title: s.person?.name || '', message: t.removeStaffConfirm, run: () => call({ action: 'staff_remove', id: s.id }, t.deleted).catch(() => {}) })} aria-label={t.delete}><Trash2 size={12} /></button> : null}
                      </td>
                    </tr>
                  ))}
                  {!d.staff.length ? <tr><td colSpan={5} className="py-4 text-center text-xs font-bold uppercase text-stone-400">{t.noStaff}</td></tr> : null}
                </tbody>
              </table>
            </div>
            <p className="text-xs font-medium text-stone-500">{t.checkInExplainer}</p>
          </AdminPanel>
        </>
      ) : null}

      <Dialog open={!!draft} onClose={() => setDraft(null)} ariaLabel={t.newShift}>
        {draft ? (
          <div>
            <div className="p-5 border-b border-stone-100 flex items-center justify-between">
              <div className="font-black text-stone-900 dark:text-white">{draft.id ? t.editShift : t.newShift}</div>
              <button type="button" onClick={() => setDraft(null)} className="p-2 rounded-xl hover:bg-stone-50 text-stone-400" aria-label={t.cancel}><X size={18} /></button>
            </div>
            <div className="p-6 space-y-3">
              <label className="block"><span className={lbl}>{t.fieldTitle}</span><input className={input} placeholder={t.titlePlaceholder} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></label>
              <label className="block"><span className={lbl}>{t.fieldDescription}</span><textarea rows={2} className={input} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></label>
              <div className="grid md:grid-cols-2 gap-3">
                <label className="block"><span className={lbl}>{t.startsAt}</span><input type="datetime-local" className={input} value={draft.starts_at} onChange={(e) => setDraft({ ...draft, starts_at: e.target.value })} /></label>
                <label className="block"><span className={lbl}>{t.endsAt}</span><input type="datetime-local" className={input} value={draft.ends_at} onChange={(e) => setDraft({ ...draft, ends_at: e.target.value })} /></label>
                <label className="block"><span className={lbl}>{t.capacity}</span><input type="number" min={1} max={500} className={input} value={draft.capacity} onChange={(e) => setDraft({ ...draft, capacity: Number(e.target.value) })} /></label>
                <label className="block"><span className={lbl}>{t.role}</span>
                  <select className={input} value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value as 'organizer' | 'volunteer' })}>
                    <option value="volunteer">{t.role_volunteer}</option>
                    <option value="organizer">{t.role_organizer}</option>
                  </select>
                </label>
                <label className="block md:col-span-2"><span className={lbl}>{t.project}</span>
                  <select className={input} value={draft.project_id} onChange={(e) => setDraft({ ...draft, project_id: e.target.value })}>
                    <option value="">{t.noProject}</option>
                    {d?.projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
                  </select>
                </label>
              </div>
              <label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" checked={draft.grants_check_in} onChange={(e) => setDraft({ ...draft, grants_check_in: e.target.checked })} />{t.grantsCheckInLabel}</label>
              <label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" checked={draft.self_signup} onChange={(e) => setDraft({ ...draft, self_signup: e.target.checked })} />{t.selfSignupLabel}</label>
              <button type="button" className={primary} disabled={busy || !draft.title.trim() || !draft.starts_at || !draft.ends_at} onClick={saveShift}>{t.save}</button>
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
