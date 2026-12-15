'use client';

import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Pin, Plus, Save, Trash2 } from 'lucide-react';
import Dialog from '@/app/components/ui/Dialog';
import Notice from '@/app/components/ui/Notice';
import { checkboxClass, dangerButtonClass, inputClass, labelClass, primaryButtonClass, secondaryButtonClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { ApiError, authFetch } from '@/lib/auth-fetch';
import { todayPrague } from '@/lib/calendar';
import { fmt } from '@/lib/format';
import {
  TASK_PRIORITIES,
  TASK_STATUSES,
  TASK_TEAMS,
  isOverdue,
  positionBetween,
  sortColumn,
  type Assignee,
  type Task,
  type TaskNote,
  type TaskPriority,
  type TaskStatus,
} from '@/lib/tasks';
import type { TeamKey } from '@/lib/teams';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { CheckboxField, EditorCard, SelectField, TextArea } from './editor';
import { LoadError, Loading, formatDateTime } from './shared';

type Section = 'board' | 'notes';
type BoardData = { items: Task[]; canEdit: boolean; viewerId: string };

const PRIORITY_CLASS: Record<TaskPriority, string> = {
  low: 'border-stone-400 text-stone-600 dark:border-stone-500 dark:text-stone-300',
  normal: 'border-black text-black dark:border-white dark:text-white',
  high: 'border-amber-500 text-amber-700 dark:border-amber-400 dark:text-amber-400',
  urgent: 'border-red-600 text-red-700 dark:border-red-400 dark:text-red-400',
};

/** Úkoly & Kanban (ADM-012, ADM-013) a sdílený zápisník výboru (ADM-048). */
export default function TasksTab({ canEdit }: { canEdit: boolean }) {
  const t = useDictionary().admin.tasks;
  const [section, setSection] = useState<Section>('board');
  const pill = (on: boolean) =>
    `inline-flex items-center gap-2 rounded-xl border-2 px-4 py-2 text-[11px] font-black uppercase tracking-[0.1em] transition focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 ${
      on
        ? 'border-green-600 bg-green-600 text-white dark:border-green-500 dark:bg-green-500 dark:text-black'
        : 'border-black bg-white text-black hover:border-green-600 hover:text-green-700 dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500 dark:hover:text-green-400'
    }`;
  return (
    <div className="space-y-6">
      <div role="group" aria-label={t.sectionsLabel} className="flex flex-wrap gap-2">
        {(['board', 'notes'] as const).map((s) => (
          <button key={s} type="button" aria-pressed={section === s} onClick={() => setSection(s)} className={pill(section === s)}>
            {t.sections[s]}
          </button>
        ))}
      </div>
      {section === 'board' ? <Board canEdit={canEdit} /> : <Notes canEdit={canEdit} />}
    </div>
  );
}

function emptyTask(status: TaskStatus): Task {
  return { id: '', title: '', description: '', status, priority: 'normal', due_date: null, team: null, position: 0, event_id: null, completed_at: null, created_at: '', updated_at: '', assignees: [] };
}

function Board({ canEdit }: { canEdit: boolean }) {
  const dict = useDictionary();
  const t = dict.admin.tasks;
  const teams = dict.calendar.teams as Record<TeamKey, string>;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [mine, setMine] = useState(false);
  const [team, setTeam] = useState<TeamKey | ''>('');
  const [editing, setEditing] = useState<Task | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropStatus, setDropStatus] = useState<TaskStatus | null>(null);
  const today = todayPrague();

  const board = useQuery({ queryKey: ['admin', 'tasks', 'board'], queryFn: () => authFetch<BoardData>('/api/admin/tasks') });
  const people = useQuery({ queryKey: ['admin', 'tasks', 'assignees'], queryFn: () => authFetch<{ items: Assignee[] }>('/api/admin/tasks/assignees'), staleTime: 300_000 });
  const names = useMemo(() => new Map((people.data?.items ?? []).map((p) => [p.id, p.name])), [people.data]);

  const move = useMutation({
    mutationFn: ({ id, status, position }: { id: string; status: TaskStatus; position: number }) => authFetch(`/api/admin/tasks/${id}`, { method: 'PATCH', body: JSON.stringify({ status, position }) }),
    onMutate: async ({ id, status, position }) => {
      await queryClient.cancelQueries({ queryKey: ['admin', 'tasks', 'board'] });
      const previous = queryClient.getQueryData<BoardData>(['admin', 'tasks', 'board']);
      if (previous) queryClient.setQueryData<BoardData>(['admin', 'tasks', 'board'], { ...previous, items: previous.items.map((i) => (i.id === id ? { ...i, status, position } : i)) });
      return { previous };
    },
    onError: (e, _v, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(['admin', 'tasks', 'board'], ctx.previous);
      showToast(errorMessage(e), 'error');
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ['admin', 'tasks', 'board'] }),
  });

  if (board.isPending) return <Loading />;
  if (board.isError) return <LoadError message={errorMessage(board.error)} onRetry={() => void board.refetch()} />;
  const { items, viewerId } = board.data;
  const visible = items.filter((i) => (!mine || i.assignees.includes(viewerId)) && (!team || i.team === team));
  const columns = Object.fromEntries(TASK_STATUSES.map((s) => [s, sortColumn(visible.filter((i) => i.status === s))])) as Record<TaskStatus, Task[]>;

  /** Přesun na konec cílového sloupce (drag & drop i klávesnicí přes šipky). */
  const moveTo = (task: Task, status: TaskStatus) => {
    if (task.status === status) return;
    const all = sortColumn(items.filter((i) => i.status === status));
    move.mutate({ id: task.id, status, position: positionBetween(all.at(-1)?.position ?? null, null) });
  };
  /** Posun v rámci sloupce o jedno místo. */
  const shift = (task: Task, dir: -1 | 1) => {
    const col = sortColumn(items.filter((i) => i.status === task.status));
    const idx = col.findIndex((i) => i.id === task.id);
    const target = idx + dir;
    if (target < 0 || target >= col.length) return;
    const before = dir === -1 ? (col[target - 1]?.position ?? null) : col[target].position;
    const after = dir === -1 ? col[target].position : (col[target + 1]?.position ?? null);
    move.mutate({ id: task.id, status: task.status, position: positionBetween(before, after) });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-sm font-bold text-black dark:text-white">
            <input type="checkbox" className={checkboxClass} checked={mine} onChange={(e) => setMine(e.target.checked)} />
            {t.onlyMine}
          </label>
          <select aria-label={t.team} value={team} onChange={(e) => setTeam(e.target.value as TeamKey | '')} className={`${inputClass} w-auto py-2`}>
            <option value="">{t.allTeams}</option>
            {TASK_TEAMS.map((k) => (
              <option key={k} value={k}>
                {teams[k]}
              </option>
            ))}
          </select>
        </div>
        {canEdit ? (
          <button type="button" className={primaryButtonClass} onClick={() => setEditing(emptyTask('todo'))}>
            <Plus size={16} aria-hidden="true" />
            {t.add}
          </button>
        ) : null}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        {TASK_STATUSES.map((status, colIndex) => (
          <section
            key={status}
            aria-label={t.statuses[status]}
            onDragOver={(e) => {
              if (!canEdit || !dragId) return;
              e.preventDefault();
              setDropStatus(status);
            }}
            onDragLeave={() => setDropStatus((s) => (s === status ? null : s))}
            onDrop={(e) => {
              e.preventDefault();
              const task = items.find((i) => i.id === dragId);
              setDragId(null);
              setDropStatus(null);
              if (task) moveTo(task, status);
            }}
            className={`min-h-48 space-y-3 rounded-2xl border-2 p-3 ${
              dropStatus === status ? 'border-green-600 bg-green-50 dark:border-green-500 dark:bg-green-950' : 'border-black bg-stone-50 dark:border-white dark:bg-stone-950'
            }`}
          >
            <h3 className="flex items-center justify-between px-1 text-xs font-black uppercase tracking-[0.14em] text-black dark:text-white">
              {t.statuses[status]}
              <span className="text-stone-500 dark:text-stone-400">{columns[status].length}</span>
            </h3>
            {columns[status].map((task) => (
              <article
                key={task.id}
                draggable={canEdit}
                onDragStart={(e) => {
                  setDragId(task.id);
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onDragEnd={() => {
                  setDragId(null);
                  setDropStatus(null);
                }}
                className={`space-y-2 rounded-xl border-2 border-black bg-white p-3 dark:border-white dark:bg-black ${dragId === task.id ? 'opacity-50' : ''} ${canEdit ? 'cursor-grab' : ''}`}
              >
                <button type="button" onClick={() => setEditing(task)} className="block w-full text-left text-sm font-extrabold text-black hover:text-green-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 dark:text-white dark:hover:text-green-400">
                  {task.title}
                </button>
                <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.08em]">
                  <span className={`rounded-md border-2 px-1.5 py-0.5 ${PRIORITY_CLASS[task.priority]}`}>{t.priorities[task.priority]}</span>
                  {task.team ? <span className="rounded-md border-2 border-black px-1.5 py-0.5 text-black dark:border-white dark:text-white">{teams[task.team]}</span> : null}
                  {task.due_date ? (
                    <span className={`rounded-md border-2 px-1.5 py-0.5 ${isOverdue(task, today) ? 'border-red-600 text-red-700 dark:border-red-400 dark:text-red-400' : 'border-stone-400 text-stone-600 dark:border-stone-500 dark:text-stone-300'}`}>
                      {isOverdue(task, today) ? `${t.overdue} · ` : ''}
                      {task.due_date}
                    </span>
                  ) : null}
                </div>
                {task.assignees.length ? <p className="text-xs font-medium text-stone-600 dark:text-stone-300">{task.assignees.map((id) => names.get(id) ?? '—').join(', ')}</p> : null}
                {canEdit ? (
                  <div className="flex gap-1">
                    <button type="button" className={smallButtonClass} disabled={colIndex === 0} aria-label={fmt(t.moveTo, { status: t.statuses[TASK_STATUSES[colIndex - 1]] ?? '' })} onClick={() => moveTo(task, TASK_STATUSES[colIndex - 1])}>
                      <ChevronLeft size={14} aria-hidden="true" />
                    </button>
                    <button type="button" className={smallButtonClass} aria-label={t.moveUp} onClick={() => shift(task, -1)}>
                      ↑
                    </button>
                    <button type="button" className={smallButtonClass} aria-label={t.moveDown} onClick={() => shift(task, 1)}>
                      ↓
                    </button>
                    <button
                      type="button"
                      className={smallButtonClass}
                      disabled={colIndex === TASK_STATUSES.length - 1}
                      aria-label={fmt(t.moveTo, { status: t.statuses[TASK_STATUSES[colIndex + 1]] ?? '' })}
                      onClick={() => moveTo(task, TASK_STATUSES[colIndex + 1])}
                    >
                      <ChevronRight size={14} aria-hidden="true" />
                    </button>
                  </div>
                ) : null}
              </article>
            ))}
            {!columns[status].length ? <p className="px-1 text-xs font-bold text-stone-500 dark:text-stone-400">{t.emptyColumn}</p> : null}
          </section>
        ))}
      </div>
      <p className="text-xs font-medium text-stone-500 dark:text-stone-400">{t.doneHint}</p>
      {editing ? <TaskDialog task={editing} people={people.data?.items ?? []} canEdit={canEdit} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

function TaskDialog({ task, people, canEdit, onClose }: { task: Task; people: Assignee[]; canEdit: boolean; onClose: () => void }) {
  const dict = useDictionary();
  const t = dict.admin.tasks;
  const teams = dict.calendar.teams as Record<TeamKey, string>;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const id = React.useId();
  const [draft, setDraft] = useState(task);
  const set = <K extends keyof Task>(key: K, value: Task[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const done = (message: string) => {
    showToast(message, 'success');
    void queryClient.invalidateQueries({ queryKey: ['admin', 'tasks', 'board'] });
    onClose();
  };
  const save = useMutation({
    mutationFn: () => {
      const body = JSON.stringify({ title: draft.title, description: draft.description, status: draft.status, priority: draft.priority, due_date: draft.due_date, team: draft.team, event_id: draft.event_id, assignees: draft.assignees });
      return task.id ? authFetch(`/api/admin/tasks/${task.id}`, { method: 'PATCH', body }) : authFetch('/api/admin/tasks', { method: 'POST', body });
    },
    onSuccess: () => done(t.saved),
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  const remove = useMutation({
    mutationFn: () => authFetch(`/api/admin/tasks/${task.id}`, { method: 'DELETE' }),
    onSuccess: () => done(t.deleted),
    onError: (e) => showToast(errorMessage(e), 'error'),
  });

  return (
    <Dialog open onClose={onClose} labelledBy={`${id}-title`}>
      <form
        className="space-y-4 p-6"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <h2 id={`${id}-title`} className="text-lg font-extrabold text-black dark:text-white">
          {task.id ? t.edit : t.add}
        </h2>
        <fieldset disabled={!canEdit} className="space-y-4">
          <div>
            <label htmlFor={`${id}-name`} className={labelClass}>
              {t.title}
            </label>
            <input id={`${id}-name`} required maxLength={200} value={draft.title} onChange={(e) => set('title', e.target.value)} className={inputClass} />
          </div>
          <TextArea label={t.description} value={draft.description} rows={4} maxLength={8000} onChange={(v) => set('description', v)} />
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField label={t.status} value={draft.status} options={TASK_STATUSES.map((s) => ({ value: s, label: t.statuses[s] }))} onChange={(v) => set('status', v)} />
            <SelectField label={t.priority} value={draft.priority} options={TASK_PRIORITIES.map((p) => ({ value: p, label: t.priorities[p] }))} onChange={(v) => set('priority', v)} />
            <div>
              <label htmlFor={`${id}-due`} className={labelClass}>
                {t.dueDate}
              </label>
              <input id={`${id}-due`} type="date" value={draft.due_date ?? ''} onChange={(e) => set('due_date', e.target.value || null)} className={inputClass} />
            </div>
            <SelectField<TeamKey | ''>
              label={t.team}
              value={draft.team ?? ''}
              options={[{ value: '', label: t.noTeam }, ...TASK_TEAMS.map((k) => ({ value: k as TeamKey | '', label: teams[k] }))]}
              onChange={(v) => set('team', v || null)}
            />
          </div>
          <fieldset>
            <legend className={labelClass}>{t.assignees}</legend>
            <p className="mb-2 text-xs font-medium text-stone-500 dark:text-stone-400">{t.assigneesHint}</p>
            <div className="grid max-h-48 gap-2 overflow-y-auto sm:grid-cols-2">
              {people.map((p) => (
                <CheckboxField
                  key={p.id}
                  label={p.name}
                  checked={draft.assignees.includes(p.id)}
                  onChange={(on) => set('assignees', on ? [...draft.assignees, p.id].slice(0, 10) : draft.assignees.filter((x) => x !== p.id))}
                />
              ))}
            </div>
          </fieldset>
        </fieldset>
        <div className="flex flex-wrap justify-between gap-2 pt-2">
          {task.id && canEdit ? (
            <button type="button" className={dangerButtonClass} disabled={remove.isPending} onClick={() => window.confirm(fmt(t.confirmDelete, { title: task.title })) && remove.mutate()}>
              <Trash2 size={14} aria-hidden="true" />
              {t.delete}
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" className={secondaryButtonClass} onClick={onClose}>
              {t.close}
            </button>
            {canEdit ? (
              <button type="submit" className={primaryButtonClass} disabled={save.isPending || !draft.title.trim()}>
                <Save size={16} aria-hidden="true" />
                {t.save}
              </button>
            ) : null}
          </div>
        </div>
      </form>
    </Dialog>
  );
}

function Notes({ canEdit }: { canEdit: boolean }) {
  const dict = useDictionary();
  const lang = useLang();
  const t = dict.admin.tasks;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ title: string; body: string; is_pinned: boolean; base: string | null } | null>(null);
  const [conflict, setConflict] = useState(false);
  const notes = useQuery({ queryKey: ['admin', 'tasks', 'notes'], queryFn: () => authFetch<{ items: TaskNote[] }>('/api/admin/tasks/notes') });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['admin', 'tasks', 'notes'] });

  const open = (note: TaskNote | null) => {
    setConflict(false);
    setSelected(note?.id ?? 'new');
    setDraft(note ? { title: note.title, body: note.body, is_pinned: note.is_pinned, base: note.updated_at } : { title: '', body: '', is_pinned: false, base: null });
  };

  const save = useMutation({
    mutationFn: () => {
      if (!draft) throw new Error('no_draft');
      const body = JSON.stringify({ title: draft.title, body: draft.body, is_pinned: draft.is_pinned, base_updated_at: draft.base });
      return selected === 'new'
        ? authFetch<{ item: TaskNote }>('/api/admin/tasks/notes', { method: 'POST', body })
        : authFetch<{ item: TaskNote }>(`/api/admin/tasks/notes/${selected}`, { method: 'PATCH', body });
    },
    onSuccess: ({ item }) => {
      showToast(t.noteSaved, 'success');
      setSelected(item.id);
      setDraft((d) => (d ? { ...d, base: item.updated_at } : d));
      setConflict(false);
      refresh();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 409) setConflict(true);
      else showToast(errorMessage(e), 'error');
    },
  });
  const remove = useMutation({
    mutationFn: (noteId: string) => authFetch(`/api/admin/tasks/notes/${noteId}`, { method: 'DELETE' }),
    onSuccess: () => {
      showToast(t.noteDeleted, 'success');
      setSelected(null);
      setDraft(null);
      refresh();
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });

  if (notes.isPending) return <Loading />;
  if (notes.isError) return <LoadError message={errorMessage(notes.error)} onRetry={() => void notes.refetch()} />;
  const items = notes.data.items;
  const current = items.find((n) => n.id === selected);

  return (
    <div className="grid gap-4 lg:grid-cols-[18rem_minmax(0,1fr)]">
      <EditorCard
        title={t.notesTitle}
        actions={
          canEdit ? (
            <button type="button" className={smallButtonClass} onClick={() => open(null)}>
              <Plus size={14} aria-hidden="true" />
              {t.newNote}
            </button>
          ) : null
        }
      >
        {items.length ? (
          <ul className="space-y-1">
            {items.map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  aria-current={selected === n.id ? 'true' : undefined}
                  onClick={() => open(n)}
                  className={`flex w-full items-center gap-2 rounded-xl border-2 px-3 py-2 text-left text-sm font-bold ${
                    selected === n.id ? 'border-green-600 text-green-700 dark:border-green-500 dark:text-green-400' : 'border-transparent text-black hover:border-black dark:text-white dark:hover:border-white'
                  }`}
                >
                  {n.is_pinned ? <Pin size={12} aria-label={t.pinned} /> : null}
                  <span className="truncate">{n.title}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm font-bold text-stone-500 dark:text-stone-400">{t.notesEmpty}</p>
        )}
      </EditorCard>
      {draft ? (
        <EditorCard title={selected === 'new' ? t.newNote : draft.title || t.newNote} hint={current ? fmt(t.noteUpdated, { date: formatDateTime(current.updated_at, lang) }) : t.notesHint}>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate();
            }}
          >
            {conflict ? (
              <Notice tone="error">
                {t.noteConflict}{' '}
                <button type="button" className="font-black underline" onClick={() => current && open(current)}>
                  {t.noteReload}
                </button>
              </Notice>
            ) : null}
            <fieldset disabled={!canEdit} className="space-y-4">
              <div>
                <label htmlFor="task-note-title" className={labelClass}>
                  {t.noteTitle}
                </label>
                <input id="task-note-title" required maxLength={200} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} className={inputClass} />
              </div>
              <TextArea label={t.noteBody} value={draft.body} rows={14} maxLength={50000} onChange={(v) => setDraft({ ...draft, body: v })} />
              <CheckboxField label={t.pinned} checked={draft.is_pinned} onChange={(v) => setDraft({ ...draft, is_pinned: v })} />
            </fieldset>
            {canEdit ? (
              <div className="flex flex-wrap justify-between gap-2">
                {selected !== 'new' && selected ? (
                  <button type="button" className={dangerButtonClass} disabled={remove.isPending} onClick={() => window.confirm(fmt(t.confirmDeleteNote, { title: draft.title })) && remove.mutate(selected)}>
                    <Trash2 size={14} aria-hidden="true" />
                    {t.delete}
                  </button>
                ) : (
                  <span />
                )}
                <button type="submit" className={primaryButtonClass} disabled={save.isPending || !draft.title.trim()}>
                  <Save size={16} aria-hidden="true" />
                  {t.save}
                </button>
              </div>
            ) : null}
          </form>
        </EditorCard>
      ) : null}
    </div>
  );
}
