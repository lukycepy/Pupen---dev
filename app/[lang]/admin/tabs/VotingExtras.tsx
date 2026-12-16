'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarPlus, ListTodo, Save } from 'lucide-react';
import { inputClass, labelClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';
import { VOTING_GROUPS, type VotingGroup, type VotingQuestion } from '@/lib/voting';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { CheckboxField, EditorCard, SelectField } from './editor';
import { LoadError, Loading } from './shared';

type GroupsResponse = { members: { id: string; name: string }[]; groups: Record<VotingGroup, string[]> };

/** Správa okruhů hlasujících: výbor a týmy (VOT-006). */
export function VotingGroups({ canEdit }: { canEdit: boolean }) {
  const dict = useDictionary();
  const t = dict.admin.votingExtras;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [group, setGroup] = useState<VotingGroup>('committee');
  const [draft, setDraft] = useState<string[] | null>(null);
  const query = useQuery({ queryKey: ['admin', 'voting-groups'], queryFn: () => authFetch<GroupsResponse>('/api/admin/voting/groups') });
  const save = useMutation({
    mutationFn: (user_ids: string[]) => authFetch('/api/admin/voting/groups', { method: 'PUT', body: JSON.stringify({ group, user_ids }) }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['admin', 'voting-groups'] });
      setDraft(null);
      showToast(t.saved, 'success');
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });

  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  const selected = draft ?? query.data.groups[group] ?? [];

  return (
    <EditorCard title={t.groupsTitle} hint={t.groupsHint}>
      <SelectField
        label={t.group}
        value={group}
        options={VOTING_GROUPS.map((g) => ({ value: g, label: `${dict.voting.groups[g]} (${query.data.groups[g]?.length ?? 0})` }))}
        onChange={(v) => {
          setGroup(v as VotingGroup);
          setDraft(null);
        }}
      />
      <fieldset disabled={!canEdit}>
        <ul className="max-h-60 space-y-1 overflow-y-auto">
          {query.data.members.map((m) => (
            <li key={m.id}>
              <CheckboxField label={m.name} checked={selected.includes(m.id)} onChange={() => setDraft(selected.includes(m.id) ? selected.filter((x) => x !== m.id) : [...selected, m.id])} />
            </li>
          ))}
        </ul>
      </fieldset>
      {canEdit ? (
        <button type="button" className={smallButtonClass} disabled={!draft || save.isPending} onClick={() => save.mutate(selected)}>
          <Save size={14} aria-hidden="true" />
          {t.save}
        </button>
      ) : null}
    </EditorCard>
  );
}

/** Ze schváleného bodu založí úkol nebo termín v kalendáři (VOT-029). */
export function FollowUp({ question, onDone }: { question: Pick<VotingQuestion, 'id' | 'follow_up_task_id' | 'follow_up_entry_id'>; onDone: () => void }) {
  const t = useDictionary().admin.votingExtras;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const [date, setDate] = useState('');
  const create = useMutation({
    mutationFn: (kind: 'task' | 'event') => authFetch(`/api/admin/voting/questions/${question.id}/follow-up`, { method: 'POST', body: JSON.stringify({ kind, date: date || null }) }),
    onSuccess: () => {
      showToast(t.created, 'success');
      onDone();
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  const done = [question.follow_up_task_id ? t.hasTask : '', question.follow_up_entry_id ? t.hasEvent : ''].filter(Boolean);
  return (
    <div className="flex flex-wrap items-end gap-2">
      {done.length ? <p className="w-full text-xs font-bold text-green-700 dark:text-green-400">{fmt(t.linked, { list: done.join(', ') })}</p> : null}
      {done.length < 2 ? (
        <label className={labelClass}>
          {t.date}
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
        </label>
      ) : null}
      {!question.follow_up_task_id ? (
        <button type="button" className={smallButtonClass} disabled={create.isPending} onClick={() => create.mutate('task')}>
          <ListTodo size={14} aria-hidden="true" />
          {t.createTask}
        </button>
      ) : null}
      {!question.follow_up_entry_id ? (
        <button type="button" className={smallButtonClass} disabled={!date || create.isPending} onClick={() => create.mutate('event')}>
          <CalendarPlus size={14} aria-hidden="true" />
          {t.createEvent}
        </button>
      ) : null}
    </div>
  );
}

/** Plné moci pro schůzi (VOT-023): zapnutí a evidence „kdo zastupuje koho“. */
export function VotingProxies({ sessionId, enabled, canEdit }: { sessionId: string; enabled: boolean; canEdit: boolean }) {
  const t = useDictionary().admin.votingExtras;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const key = ['admin', 'voting-proxies', sessionId];
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const query = useQuery({ queryKey: key, queryFn: () => authFetch<{ enabled: boolean; items: { from_user: string; to_user: string }[]; members: { id: string; name: string }[] }>(`/api/admin/voting/sessions/${sessionId}/proxies`) });
  const post = useMutation({
    mutationFn: (body: Record<string, unknown>) => authFetch(`/api/admin/voting/sessions/${sessionId}/proxies`, { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: () => {
      setFrom('');
      void queryClient.invalidateQueries({ queryKey: key });
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  const { items, members } = query.data;
  const on = query.data.enabled ?? enabled;
  const name = (id: string) => members.find((m) => m.id === id)?.name ?? '—';
  const options = [{ value: '', label: '—' }, ...members.map((m) => ({ value: m.id, label: m.name }))];

  return (
    <EditorCard title={t.proxiesTitle} hint={t.proxiesHint}>
      <CheckboxField label={t.proxiesEnabled} checked={on} disabled={!canEdit || post.isPending} onChange={(v) => post.mutate({ action: 'toggle', enabled: v })} />
      {on ? (
        <>
          <ul className="space-y-2">
            {items.map((p) => (
              <li key={p.from_user} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-black p-3 text-sm font-bold text-black dark:border-white dark:text-white">
                {name(p.to_user)} ← {name(p.from_user)}
                {canEdit ? (
                  <button type="button" className={smallButtonClass} disabled={post.isPending} onClick={() => post.mutate({ action: 'remove', from_user: p.from_user })}>{t.proxyRemove}</button>
                ) : null}
              </li>
            ))}
          </ul>
          {canEdit ? (
            <div className="space-y-3">
              <SelectField label={t.proxyFrom} value={from} options={options} onChange={setFrom} />
              <SelectField label={t.proxyTo} value={to} options={options.filter((o) => o.value !== from || !o.value)} onChange={setTo} />
              <button type="button" className={smallButtonClass} disabled={!from || !to || from === to || post.isPending} onClick={() => post.mutate({ action: 'add', from_user: from, to_user: to })}>{t.proxyAdd}</button>
            </div>
          ) : null}
        </>
      ) : null}
    </EditorCard>
  );
}
