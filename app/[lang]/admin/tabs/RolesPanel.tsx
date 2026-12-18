'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import FormField from '@/app/components/ui/FormField';
import { smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';
import { accessRank, type ModuleAccess, type ModulePermissions } from '@/lib/rbac';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { CheckboxField, DateTimeField, EditorCard, SelectField } from './editor';
import { LoadError, Loading, formatDateTime, useModuleName } from './shared';

type Data = {
  roles: { id: string; name: string; permissions: ModulePermissions }[];
  assignments: { role_id: string; user_id: string }[];
  delegations: { id: string; from_user: string; to_user: string; permissions: ModulePermissions; starts_at: string; ends_at: string; note: string }[];
  staff: { id: string; name: string; email: string; role: string }[];
  keys: string[];
  viewer: { id: string; isSuper: boolean; own: ModulePermissions };
};

function Matrix({ keys, value, onChange, max }: { keys: string[]; value: ModulePermissions; onChange: (v: ModulePermissions) => void; max?: ModulePermissions }) {
  const t = useDictionary().admin;
  const moduleName = useModuleName();
  return (
    <ul className="grid gap-2 sm:grid-cols-2">
      {keys
        .filter((k) => !max || max[k])
        .map((k) => (
          <li key={k}>
            <SelectField
              label={moduleName(k)}
              value={value[k] ?? ''}
              options={[{ value: '', label: t.rolesPanel.none }, ...(['view', 'edit'] as const).filter((l) => !max || accessRank(l) <= accessRank(max[k])).map((l) => ({ value: l, label: t.access[l] }))]}
              onChange={(v) => {
                const next = { ...value };
                if (v) next[k] = v as ModuleAccess;
                else delete next[k];
                onChange(next);
              }}
            />
          </li>
        ))}
    </ul>
  );
}

/** Vlastní role (ADM-009) a dočasné zastupování (ADM-010). */
export default function RolesPanel() {
  const t = useDictionary().admin.rolesPanel;
  const lang = useLang();
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const key = ['admin', 'roles'];
  const query = useQuery({ queryKey: key, queryFn: () => authFetch<Data>('/api/admin/roles') });
  const [role, setRole] = useState<{ id?: string; name: string; permissions: ModulePermissions } | null>(null);
  const [delegation, setDelegation] = useState<{ from_user: string; to_user: string; permissions: ModulePermissions; starts_at: string | null; ends_at: string | null; note: string } | null>(null);
  const post = useMutation({
    mutationFn: (body: Record<string, unknown>) => authFetch('/api/admin/roles', { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: (_res, body) => {
      if (body.action === 'save_role') setRole(null);
      if (body.action === 'delegate') setDelegation(null);
      showToast(t.saved, 'success');
      void queryClient.invalidateQueries({ queryKey: key });
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });

  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  const data = query.data;
  const { isSuper, id: me, own } = data.viewer;
  const name = (id: string) => data.staff.find((s) => s.id === id)?.name ?? '—';
  const people = data.staff.map((s) => ({ value: s.id, label: s.email && s.email !== s.name ? `${s.name} (${s.email})` : s.name }));

  return (
    <>
      <EditorCard title={t.rolesTitle} hint={t.rolesHint}>
        {!data.roles.length ? <p className="text-sm font-medium text-stone-500 dark:text-stone-400">{t.noRoles}</p> : null}
        {data.roles.map((r) => (
          <div key={r.id} className="space-y-2 rounded-xl border-2 border-black p-3 dark:border-white">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-extrabold text-black dark:text-white">
                {r.name} <span className="text-xs font-medium text-stone-500 dark:text-stone-400">{fmt(t.moduleCount, { count: Object.keys(r.permissions).length })}</span>
              </p>
              {isSuper ? (
                <div className="flex gap-2">
                  <button type="button" className={smallButtonClass} onClick={() => setRole(r)}>{t.edit}</button>
                  <button type="button" className={smallButtonClass} aria-label={`${t.remove}: ${r.name}`} onClick={() => window.confirm(t.confirmRemove) && post.mutate({ action: 'delete_role', id: r.id })}>
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                </div>
              ) : null}
            </div>
            {isSuper ? (
              <details>
                <summary className="cursor-pointer text-xs font-black uppercase tracking-[0.12em] text-black dark:text-white">{t.members}</summary>
                <ul className="mt-2 space-y-1">
                  {data.staff.filter((s) => s.role !== 'superadmin').map((s) => {
                    const assigned = data.assignments.some((a) => a.role_id === r.id && a.user_id === s.id);
                    return (
                      <li key={s.id}>
                        <CheckboxField label={s.name} checked={assigned} disabled={post.isPending} onChange={() => post.mutate({ action: 'assign', role_id: r.id, user_id: s.id, assigned: !assigned })} />
                      </li>
                    );
                  })}
                </ul>
              </details>
            ) : null}
          </div>
        ))}
        {isSuper && !role ? (
          <button type="button" className={smallButtonClass} onClick={() => setRole({ name: '', permissions: {} })}>
            <Plus size={14} aria-hidden="true" />
            {t.newRole}
          </button>
        ) : null}
        {role ? (
          <div className="space-y-3">
            <FormField label={t.roleName} value={role.name} maxLength={60} onChange={(e) => setRole({ ...role, name: e.target.value })} />
            <Matrix keys={data.keys} value={role.permissions} onChange={(permissions) => setRole({ ...role, permissions })} />
            <div className="flex gap-2">
              <button type="button" className={smallButtonClass} disabled={post.isPending || role.name.trim().length < 2 || !Object.keys(role.permissions).length} onClick={() => post.mutate({ action: 'save_role', id: role.id, name: role.name, permissions: role.permissions })}>{t.save}</button>
              <button type="button" className={smallButtonClass} onClick={() => setRole(null)}>{t.cancel}</button>
            </div>
          </div>
        ) : null}
      </EditorCard>

      <EditorCard title={t.delegationTitle} hint={t.delegationHint}>
        {!data.delegations.length ? <p className="text-sm font-medium text-stone-500 dark:text-stone-400">{t.noDelegations}</p> : null}
        <ul className="space-y-2">
          {data.delegations.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-black p-3 text-sm dark:border-white">
              <span className="font-medium text-black dark:text-white">
                <strong>{name(d.from_user)} → {name(d.to_user)}</strong> · {formatDateTime(d.starts_at, lang)} – {formatDateTime(d.ends_at, lang)} · {fmt(t.moduleCount, { count: Object.keys(d.permissions).length })}
                {d.note ? ` · ${d.note}` : ''}
              </span>
              {isSuper || d.from_user === me ? (
                <button type="button" className={smallButtonClass} disabled={post.isPending} onClick={() => post.mutate({ action: 'revoke', id: d.id })}>{t.revoke}</button>
              ) : null}
            </li>
          ))}
        </ul>
        {!delegation ? (
          <button type="button" className={smallButtonClass} onClick={() => setDelegation({ from_user: me, to_user: '', permissions: {}, starts_at: new Date().toISOString(), ends_at: null, note: '' })}>
            <Plus size={14} aria-hidden="true" />
            {t.newDelegation}
          </button>
        ) : (
          <div className="space-y-3">
            {isSuper ? <SelectField label={t.from} value={delegation.from_user} options={people} onChange={(from_user) => setDelegation({ ...delegation, from_user })} /> : null}
            <SelectField label={t.to} value={delegation.to_user} options={[{ value: '', label: t.chooseRecipient }, ...people.filter((p) => p.value !== delegation.from_user)]} hint={people.filter((p) => p.value !== delegation.from_user).length ? undefined : t.noRecipients} onChange={(to_user) => setDelegation({ ...delegation, to_user })} />
            <div className="grid gap-3 sm:grid-cols-2">
              <DateTimeField label={t.startsAt} value={delegation.starts_at} onChange={(starts_at) => setDelegation({ ...delegation, starts_at })} />
              <DateTimeField label={t.endsAt} value={delegation.ends_at} onChange={(ends_at) => setDelegation({ ...delegation, ends_at })} />
            </div>
            <Matrix keys={isSuper ? data.keys : data.keys.filter((k) => k !== 'users')} value={delegation.permissions} max={isSuper ? undefined : own} onChange={(permissions) => setDelegation({ ...delegation, permissions })} />
            <FormField label={t.note} value={delegation.note} maxLength={300} onChange={(e) => setDelegation({ ...delegation, note: e.target.value })} />
            <div className="flex gap-2">
              <button type="button" className={smallButtonClass} disabled={post.isPending || !delegation.to_user || !delegation.starts_at || !delegation.ends_at || !Object.keys(delegation.permissions).length} onClick={() => post.mutate({ action: 'delegate', ...delegation })}>{t.save}</button>
              <button type="button" className={smallButtonClass} onClick={() => setDelegation(null)}>{t.cancel}</button>
            </div>
          </div>
        )}
      </EditorCard>
    </>
  );
}
