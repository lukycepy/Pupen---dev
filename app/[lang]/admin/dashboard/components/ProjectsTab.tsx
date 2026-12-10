'use client';

import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronDown, Loader2, Pencil, Plus, QrCode, Search, Trash2, X } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import ConfirmModal from '@/app/components/ConfirmModal';
import Dialog from '@/app/components/ui/Dialog';
import { authJson } from '@/lib/http/auth-fetch';
import AdminModuleHeader from './ui/AdminModuleHeader';
import AdminPanel from './ui/AdminPanel';
import PersonPicker from './PersonPicker';

type Person = { id: string; name: string; email: string | null };
type Member = { id: string; user_id: string; role: string; status: string; message: string | null; created_at: string; decided_at: string | null; person: Person | null };
type Project = { id: string; title: string; description: string; tags: string[]; status: string; event_id: string | null; owner: Person | null; created_at: string; created_by_email: string | null; members: Member[] };
type EventRef = { id: string; title: string; date: string | null };
type Data = { projects: Project[]; events: EventRef[]; canManageStaff: boolean };

const STATUSES = ['open', 'in_progress', 'paused', 'done', 'closed', 'archived'];
const ROLES = ['lead', 'organizer', 'volunteer', 'member'];
const STATUS_CLS: Record<string, string> = {
  open: 'bg-green-100 text-green-800',
  in_progress: 'bg-amber-100 text-amber-800',
  paused: 'bg-stone-200 text-stone-700',
  done: 'bg-sky-100 text-sky-800',
  closed: 'bg-stone-100 text-stone-500',
  archived: 'bg-stone-100 text-stone-400',
};
const input = 'w-full bg-stone-50 border border-stone-200 rounded-xl px-3 py-2 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-green-500';
const lbl = 'block text-[10px] font-black uppercase tracking-widest text-stone-400 mb-1';
const btn = 'inline-flex items-center gap-1 rounded-xl px-3 py-2 text-[10px] font-black uppercase tracking-widest border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-50';
const primary = 'inline-flex items-center gap-2 rounded-xl px-4 py-3 text-[10px] font-black uppercase tracking-widest bg-green-600 text-white hover:bg-green-700 disabled:opacity-50';

type Draft = { id?: string; title: string; description: string; tags: string; status: string; event_id: string };

export default function ProjectsTab({ lang, readOnly }: { lang: string; readOnly?: boolean }) {
  const t = useDictionary().adminProjects as Record<string, string>;
  const { showToast } = useToast();
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('active');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Project | null>(null);
  const [busy, setBusy] = useState(false);
  const locale = lang === 'en' ? 'en-GB' : 'cs-CZ';

  const query = useQuery({ queryKey: ['admin_projects'], queryFn: () => authJson<Data>('/api/admin/projects') });
  const data = query.data;
  const err = (e: unknown) => {
    const code = e instanceof Error ? e.message : String(e);
    return t[`err_${code}`] || code;
  };
  const call = async (payload: Record<string, unknown>, okMsg?: string) => {
    setBusy(true);
    try {
      const res = await authJson<Record<string, unknown>>('/api/admin/projects', { method: 'POST', json: payload });
      if (okMsg) showToast(okMsg, 'success');
      await qc.invalidateQueries({ queryKey: ['admin_projects'] });
      return res;
    } catch (e) {
      showToast(err(e), 'error');
      throw e;
    } finally {
      setBusy(false);
    }
  };

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data?.projects || []).filter((p) => {
      if (statusFilter === 'active' && ['closed', 'archived', 'done'].includes(p.status)) return false;
      if (statusFilter === 'pending' && !p.members.some((m) => m.status === 'pending')) return false;
      if (!['active', 'pending', 'all'].includes(statusFilter) && p.status !== statusFilter) return false;
      if (!needle) return true;
      return `${p.title} ${p.description} ${p.tags.join(' ')}`.toLowerCase().includes(needle);
    });
  }, [data?.projects, q, statusFilter]);

  const pendingTotal = (data?.projects || []).reduce((a, p) => a + p.members.filter((m) => m.status === 'pending').length, 0);
  const eventLabel = (id: string | null) => {
    const e = data?.events.find((x) => x.id === id);
    return e ? `${e.title}${e.date ? ` · ${new Date(e.date).toLocaleDateString(locale)}` : ''}` : null;
  };

  const save = async () => {
    if (!draft) return;
    const payload = { title: draft.title, description: draft.description, tags: draft.tags, status: draft.status, event_id: draft.event_id || null };
    await call(draft.id ? { action: 'update', id: draft.id, ...payload } : { action: 'create', ...payload }, t.saved).then(() => setDraft(null)).catch(() => {});
  };

  const grant = (p: Project) =>
    call({ action: 'grant_checkin', projectId: p.id })
      .then((r) => showToast(t.grantedMsg.replace('{added}', String(r.added ?? 0)).replace('{updated}', String(r.updated ?? 0)), 'success'))
      .catch(() => {});

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <ConfirmModal
        isOpen={!!confirm}
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          const p = confirm;
          setConfirm(null);
          if (p) call({ action: 'delete', id: p.id }, t.deleted).catch(() => {});
        }}
        title={confirm?.title || ''}
        message={t.deleteConfirm}
        confirmLabel={t.delete}
        cancelLabel={t.cancel}
      />
      <AdminModuleHeader
        title={t.title}
        description={t.description}
        actions={!readOnly ? (
          <button type="button" className={primary} onClick={() => setDraft({ title: '', description: '', tags: '', status: 'open', event_id: '' })}>
            <Plus size={14} />{t.newProject}
          </button>
        ) : null}
      />

      <AdminPanel className="p-5 flex flex-col gap-3 md:flex-row md:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-300" size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.search} className={`${input} pl-9`} />
        </div>
        <select aria-label={t.filter} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={`${input} md:w-60`}>
          <option value="active">{t.filterActive}</option>
          <option value="pending">{t.filterPending} ({pendingTotal})</option>
          <option value="all">{t.filterAll}</option>
          {STATUSES.map((s) => <option key={s} value={s}>{t[`status_${s}`] || s}</option>)}
        </select>
      </AdminPanel>

      {query.isLoading ? (
        <div className="py-16 flex justify-center"><Loader2 className="animate-spin text-stone-300" /></div>
      ) : query.error ? (
        <AdminPanel className="p-6 text-sm font-bold text-red-600">{err(query.error)}</AdminPanel>
      ) : filtered.length === 0 ? (
        <AdminPanel className="p-10 text-center text-xs font-bold uppercase tracking-widest text-stone-400">{t.empty}</AdminPanel>
      ) : (
        <div className="space-y-3">
          {filtered.map((p) => {
            const approved = p.members.filter((m) => m.status === 'approved');
            const pending = p.members.filter((m) => m.status === 'pending');
            const open = expanded === p.id;
            return (
              <AdminPanel key={p.id} className="p-5">
                <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-lg px-2 py-0.5 text-[10px] font-black uppercase ${STATUS_CLS[p.status] || ''}`}>{t[`status_${p.status}`] || p.status}</span>
                      <span className="text-lg font-black text-stone-900 dark:text-white">{p.title}</span>
                    </div>
                    <div className="mt-1 text-sm font-medium text-stone-600 whitespace-pre-line line-clamp-3">{p.description}</div>
                    <div className="mt-2 flex flex-wrap gap-2 text-[10px] font-black uppercase tracking-widest text-stone-500">
                      <span>{t.team}: {approved.length}</span>
                      {pending.length ? <span className="text-amber-700">{t.pending}: {pending.length}</span> : null}
                      {p.owner ? <span>{t.lead}: {p.owner.name}</span> : null}
                      {p.event_id ? <span className="text-green-700">{t.event}: {eventLabel(p.event_id) || '—'}</span> : null}
                      {p.tags.map((tag) => <span key={tag} className="rounded-full border border-stone-200 px-2">{tag}</span>)}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-1">
                    <button type="button" className={btn} onClick={() => setExpanded(open ? null : p.id)} aria-expanded={open}>
                      <ChevronDown size={12} className={open ? 'rotate-180' : ''} />{t.members}
                    </button>
                    {!readOnly ? (
                      <>
                        {data?.canManageStaff && p.event_id ? (
                          <button type="button" className={btn} disabled={busy || !approved.length} onClick={() => grant(p)} title={t.grantCheckinHint}><QrCode size={12} />{t.grantCheckin}</button>
                        ) : null}
                        <button type="button" className={btn} onClick={() => setDraft({ id: p.id, title: p.title, description: p.description, tags: p.tags.join(', '), status: p.status, event_id: p.event_id || '' })} aria-label={t.edit}><Pencil size={12} /></button>
                        <button type="button" className={`${btn} !text-red-600`} onClick={() => setConfirm(p)} aria-label={t.delete}><Trash2 size={12} /></button>
                      </>
                    ) : null}
                  </div>
                </div>

                {open ? (
                  <div className="mt-4 space-y-2 border-t border-stone-100 pt-4">
                    {!readOnly ? (
                      <div className="max-w-md">
                        <PersonPicker placeholder={t.addMember} onPick={(u) => call({ action: 'member_add', projectId: p.id, userId: u.id, role: 'member' }, t.saved).catch(() => {})} />
                      </div>
                    ) : null}
                    {p.members.length === 0 ? <div className="text-xs font-bold uppercase text-stone-400">{t.noMembers}</div> : null}
                    {p.members.map((m) => (
                      <div key={m.id} className="flex flex-col gap-2 rounded-2xl bg-stone-50 p-3 md:flex-row md:items-center">
                        <div className="min-w-0 flex-1">
                          <div className="font-bold text-stone-800">{m.person?.name || '—'} <span className="text-xs font-medium text-stone-400">{m.person?.email}</span></div>
                          {m.message ? <div className="text-xs text-stone-500 italic">„{m.message}“</div> : null}
                          <div className="text-[10px] font-bold text-stone-400">{new Date(m.created_at).toLocaleString(locale)} · {t[`mstatus_${m.status}`] || m.status}</div>
                        </div>
                        {!readOnly ? (
                          <div className="flex flex-wrap items-center gap-1">
                            <select aria-label={t.role} value={m.role} disabled={busy} className="rounded-xl border border-stone-200 bg-white px-2 py-1.5 text-xs font-bold" onChange={(e) => call({ action: 'member_decide', memberId: m.id, role: e.target.value }).catch(() => {})}>
                              {ROLES.map((r) => <option key={r} value={r}>{t[`role_${r}`] || r}</option>)}
                            </select>
                            {m.status !== 'approved' ? <button type="button" className={`${btn} !text-green-700`} disabled={busy} onClick={() => call({ action: 'member_decide', memberId: m.id, status: 'approved' }, t.approved).catch(() => {})}><Check size={12} />{t.approve}</button> : null}
                            {m.status === 'pending' || m.status === 'approved' ? <button type="button" className={`${btn} !text-red-600`} disabled={busy} onClick={() => call({ action: 'member_decide', memberId: m.id, status: m.status === 'pending' ? 'rejected' : 'left' }, t.saved).catch(() => {})}><X size={12} />{m.status === 'pending' ? t.reject : t.remove}</button> : null}
                          </div>
                        ) : (
                          <span className="text-xs font-bold text-stone-500">{t[`role_${m.role}`] || m.role}</span>
                        )}
                      </div>
                    ))}
                  </div>
                ) : null}
              </AdminPanel>
            );
          })}
        </div>
      )}

      <Dialog open={!!draft} onClose={() => setDraft(null)} ariaLabel={t.newProject}>
        {draft ? (
          <div>
            <div className="p-5 border-b border-stone-100 flex items-center justify-between">
              <div className="font-black text-stone-900 dark:text-white">{draft.id ? t.editProject : t.newProject}</div>
              <button type="button" onClick={() => setDraft(null)} className="p-2 rounded-xl hover:bg-stone-50 text-stone-400" aria-label={t.cancel}><X size={18} /></button>
            </div>
            <div className="p-6 space-y-3">
              <label className="block"><span className={lbl}>{t.fieldTitle}</span><input className={input} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></label>
              <label className="block"><span className={lbl}>{t.fieldDescription}</span><textarea rows={5} className={input} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></label>
              <label className="block"><span className={lbl}>{t.fieldTags}</span><input className={input} value={draft.tags} onChange={(e) => setDraft({ ...draft, tags: e.target.value })} /></label>
              <div className="grid md:grid-cols-2 gap-3">
                <label className="block"><span className={lbl}>{t.fieldStatus}</span>
                  <select className={input} value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value })}>
                    {STATUSES.map((s) => <option key={s} value={s}>{t[`status_${s}`] || s}</option>)}
                  </select>
                </label>
                <label className="block"><span className={lbl}>{t.fieldEvent}</span>
                  <select className={input} value={draft.event_id} onChange={(e) => setDraft({ ...draft, event_id: e.target.value })}>
                    <option value="">{t.noEvent}</option>
                    {data?.events.map((e) => <option key={e.id} value={e.id}>{e.title}{e.date ? ` · ${new Date(e.date).toLocaleDateString(locale)}` : ''}</option>)}
                  </select>
                </label>
              </div>
              <p className="text-xs font-medium text-stone-500">{t.eventHint}</p>
              <button type="button" className={primary} disabled={busy || !draft.title.trim() || !draft.description.trim()} onClick={save}>{t.save}</button>
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
