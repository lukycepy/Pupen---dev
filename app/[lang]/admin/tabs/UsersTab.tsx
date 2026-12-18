'use client';

import React, { useEffect, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, IdCard, KeyRound, Pencil, Power, Search } from 'lucide-react';
import Dialog from '@/app/components/ui/Dialog';
import Notice from '@/app/components/ui/Notice';
import { useToast } from '@/app/context/ToastContext';
import { useDictionary } from '@/app/context/DictionaryContext';
import { checkboxClass, dangerButtonClass, inputClass, labelClass, primaryButtonClass, secondaryButtonClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { MEMBER_LIMITS, type AdminMembership } from '@/lib/members';
import { authFetch } from '@/lib/auth-fetch';
import BulkInvite from './BulkInvite';
import { fmt, initials } from '@/lib/format';
import { displayName as realDisplayName, isRealName } from '@/lib/real-name';
import { ROLES, accessRank, roleRank, type ModuleAccess, type ModulePermissions, type Profile, type Role } from '@/lib/rbac';
import type { AdminViewer } from '../AdminShell';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import AccessReview from './AccessReview';
import RolesPanel from './RolesPanel';
import SavedViews from './SavedViews';
import { BulkBar, downloadCsv, useSelection } from './bulk';
import { ADMIN_OVERVIEW_QUERY_KEY } from './DashboardTab';
import { LoadError, Loading, cardClass, useModuleName } from './shared';

type UsersResponse = {
  users: Profile[];
  total: number;
  page: number;
  pageSize: number;
  permissionKeys: string[];
  /** Modul 4: členství (jen s oprávněním k modulu members, jinak null). */
  membership: Record<string, AdminMembership> | null;
  lifecycle: Record<string, { scheduled_deletion_at: string | null; days_left: number | null; archived_at: string | null }> | null;
  viewer: { id: string; role: Role; canEdit: boolean; permissions: Record<string, ModuleAccess | null> };
};

type Patch = { role?: Role; is_active?: boolean; module_permissions?: ModulePermissions };

function useDebounced<T>(value: T, ms: number) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return debounced;
}

export default function UsersTab({ viewer, canEdit, membersAccess = null }: { viewer: AdminViewer; canEdit: boolean; membersAccess?: ModuleAccess | null }) {
  const t = useDictionary().admin;
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [view, setView] = useState('all');
  const q = useDebounced(search.trim(), 300);
  const [editing, setEditing] = useState<Profile | null>(null);
  const [editingMembership, setEditingMembership] = useState<Profile | null>(null);
  const [editingIdentity, setEditingIdentity] = useState<Profile | null>(null);

  const selection = useSelection();
  const clearSelection = selection.clear;

  useEffect(() => setPage(1), [q]);
  // Výběr platí jen pro právě zobrazenou stránku.
  useEffect(() => clearSelection(), [q, page, view]); // eslint-disable-line react-hooks/exhaustive-deps

  const query = useQuery({
    queryKey: ['admin', 'users', q, page, view],
    queryFn: () => authFetch<UsersResponse>(`/api/admin/users?q=${encodeURIComponent(q)}&page=${page}&view=${view}`),
    placeholderData: keepPreviousData,
  });

  const mutation = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Patch }) =>
      authFetch<{ user: Profile }>(`/api/admin/users/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
    onSuccess: () => {
      showToast(t.users.saved, 'success');
      void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      void queryClient.invalidateQueries({ queryKey: ADMIN_OVERVIEW_QUERY_KEY });
    },
    onError: (error) => showToast(errorMessage(error), 'error'),
  });

  const viewerRank = roleRank(viewer.role);
  const isSuper = viewer.role === 'superadmin';
  /** Zrcadlí pravidla API: nikdy sám sebe; ne-superadmin jen uživatele s nižší rolí. */
  const canManage = (user: Profile) => canEdit && user.id !== viewer.id && (isSuper || roleRank(user.role) < viewerRank);
  const assignableRoles = ROLES.filter((role) => isSuper || roleRank(role) < viewerRank);

  const displayName = (user: Profile) => realDisplayName(user) || t.users.noName;
  const hasRealName = (user: Profile) => isRealName(user.full_name);

  const toggleActive = (user: Profile) => {
    if (user.is_active && !window.confirm(fmt(t.users.confirmDeactivate, { name: displayName(user) }))) return;
    mutation.mutate({ id: user.id, patch: { is_active: !user.is_active } });
  };

  const membershipMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: AdminMembership }) =>
      authFetch<{ membership: AdminMembership }>(`/api/admin/members/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
    onSuccess: () => {
      showToast(t.users.membershipSaved, 'success');
      setEditingMembership(null);
      void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
    onError: (error) => showToast(errorMessage(error), 'error'),
  });

  const data = query.data;
  const showMembership = !!data?.membership && membersAccess !== null;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="space-y-6">
      {!canEdit ? <Notice tone="info">{t.states.readOnly}</Notice> : null}

      {viewer.role === 'admin' || viewer.role === 'superadmin' ? <AccessReview /> : null}
      <RolesPanel />

      <div className={cardClass}>
        <label htmlFor="admin-user-search" className="sr-only">
          {t.users.searchLabel}
        </label>
        <div className="relative">
          <Search size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-stone-500 dark:text-stone-400" aria-hidden="true" />
          <input
            id="admin-user-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.users.searchPlaceholder}
            className={`${inputClass} pl-11`}
            maxLength={100}
          />
        </div>
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label={t.users.viewsLabel}>
          {(['all', 'members', 'pending', 'staff', 'inactive', 'deletion'] as const).map((v) => (
            <button key={v} type="button" aria-pressed={view === v} className={`${smallButtonClass} ${view === v ? 'ring-2 ring-green-600' : ''}`} onClick={() => { setView(v); setPage(1); }}>{t.users.views[v]}</button>
          ))}
        </div>
        {data ? <p className="mt-3 text-xs font-bold text-stone-500 dark:text-stone-400">{fmt(t.users.total, { count: data.total })}</p> : null}
        <div className="mt-3">
          <SavedViews tableKey="views.users" current={{ q: search }} onApply={(f) => setSearch(f.q ?? '')} />
        </div>
      </div>

      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : !data || data.users.length === 0 ? (
        <div className={`${cardClass} text-center text-sm font-bold text-stone-500 dark:text-stone-400`}>{t.users.empty}</div>
      ) : (
        <>
        <BulkBar
          count={selection.selected.length}
          onDone={() => {
            selection.clear();
            void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
          }}
          actions={[
            ...(['activate', 'deactivate'] as const)
              .filter(() => canEdit)
              .map((kind) => ({
                label: t.users[kind],
                confirm: fmt(t.bulk.confirm, { action: t.users[kind], count: selection.selected.length }),
                run: () =>
                  data.users
                    .filter((u) => selection.selected.includes(u.id) && canManage(u))
                    .map((u) => authFetch(`/api/admin/users/${u.id}`, { method: 'PATCH', body: JSON.stringify({ is_active: kind === 'activate' }) })),
              })),
            {
              label: t.bulk.exportCsv,
              run: () =>
                downloadCsv('uzivatele.csv', [
                  [t.users.colUser, 'e-mail', t.users.colRole, t.users.colStatus],
                  ...data.users.filter((u) => selection.selected.includes(u.id)).map((u) => [displayName(u), u.email ?? '', t.roles[u.role], u.is_active ? t.users.active : t.users.inactive]),
                ]),
            },
          ]}
        />
        {canEdit && viewerRank >= roleRank('admin') ? <BulkInvite roles={assignableRoles} /> : null}
        <div className={`${cardClass} overflow-x-auto p-0 sm:p-0`}>
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b-2 border-black text-[11px] font-black uppercase tracking-[0.12em] text-stone-600 dark:border-white dark:text-stone-300">
                <th scope="col" className="w-10 py-4 pl-6">
                  <input type="checkbox" className={checkboxClass} aria-label={t.bulk.selectAll} checked={selection.selected.length === data.users.length} onChange={(e) => selection.setAll(data.users.map((u) => u.id), e.target.checked)} />
                </th>
                <th scope="col" className="px-6 py-4">{t.users.colUser}</th>
                <th scope="col" className="px-4 py-4">{t.users.colRole}</th>
                <th scope="col" className="px-4 py-4">{t.users.colStatus}</th>
                {showMembership ? <th scope="col" className="px-4 py-4">{t.users.colMembership}</th> : null}
                <th scope="col" className="px-4 py-4 text-right">{t.users.colActions}</th>
              </tr>
            </thead>
            <tbody>
              {data.users.map((user) => {
                const manageable = canManage(user);
                const isSelf = user.id === viewer.id;
                const busy = mutation.isPending && mutation.variables?.id === user.id;
                return (
                  <tr key={user.id} className="border-b border-stone-200 last:border-0 dark:border-stone-800">
                    <td className="py-4 pl-6">
                      <input type="checkbox" className={checkboxClass} aria-label={fmt(t.bulk.selectRow, { name: displayName(user) })} checked={selection.selected.includes(user.id)} onChange={() => selection.toggle(user.id)} />
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-green-600 text-[11px] font-black text-white dark:bg-green-500 dark:text-black" aria-hidden="true">
                          {initials(hasRealName(user) ? user.full_name : displayName(user), user.email)}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate font-bold text-black dark:text-white">
                            {displayName(user)}
                            {!hasRealName(user) ? <span className="ml-2 rounded-md border-2 border-amber-600 px-1.5 py-0.5 text-[10px] font-black uppercase text-amber-700 dark:border-amber-400 dark:text-amber-300">{t.users.missingName}</span> : null}
                            {isSelf ? <span className="ml-2 text-xs font-black uppercase text-green-600 dark:text-green-400">({t.users.you})</span> : null}
                          </p>
                          <p className="truncate text-xs font-medium text-stone-500 dark:text-stone-400">
                            {user.email}
                            {user.username ? ` · @${user.username}` : ''}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      {manageable ? (
                        <select
                          value={user.role}
                          disabled={busy}
                          onChange={(e) => mutation.mutate({ id: user.id, patch: { role: e.target.value as Role } })}
                          aria-label={fmt(t.users.roleLabel, { name: displayName(user) })}
                          className={`${inputClass} w-auto min-w-[9.5rem] py-2 pr-8`}
                        >
                          {(assignableRoles.includes(user.role) ? assignableRoles : [user.role, ...assignableRoles]).map((role) => (
                            <option key={role} value={role}>
                              {t.roles[role]}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="font-bold text-black dark:text-white" title={isSelf ? t.users.selfHint : undefined}>
                          {t.roles[user.role]}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-4">
                      <span
                        className={`inline-flex rounded-lg border-2 px-2 py-1 text-[11px] font-black uppercase tracking-[0.08em] ${
                          user.is_active
                            ? 'border-green-600 text-green-700 dark:border-green-500 dark:text-green-400'
                            : 'border-red-600 text-red-700 dark:border-red-500 dark:text-red-400'
                        }`}
                      >
                        {user.is_active ? t.users.active : t.users.inactive}
                      </span>
                      {data.lifecycle?.[user.id]?.scheduled_deletion_at ? (
                        <span className="mt-1 block text-[11px] font-black uppercase tracking-[0.08em] text-red-700 dark:text-red-400">
                          {fmt(t.users.toDelete, { days: data.lifecycle[user.id].days_left ?? 0 })}
                        </span>
                      ) : null}
                      {data.lifecycle?.[user.id]?.archived_at ? <span className="mt-1 block text-[11px] font-black uppercase tracking-[0.08em] text-stone-600 dark:text-stone-300">{t.users.archived}</span> : null}
                    </td>
                    {showMembership ? (
                      <td className="px-4 py-4">
                        {data.membership?.[user.id]?.is_member ? (
                          <span className="inline-flex rounded-lg border-2 border-green-600 bg-green-600 px-2 py-1 text-[11px] font-black uppercase tracking-[0.08em] text-white dark:border-green-500 dark:bg-green-500 dark:text-black">
                            {t.users.member}
                          </span>
                        ) : (
                          <span className="text-xs font-bold text-stone-500 dark:text-stone-400">{t.users.notMember}</span>
                        )}
                      </td>
                    ) : null}
                    <td className="px-4 py-4">
                      <div className="flex flex-wrap justify-end gap-2">
                        {membersAccess === 'edit' ? (
                          <button type="button" onClick={() => setEditingIdentity(user)} className={smallButtonClass} title={t.users.edit} aria-label={`${t.users.edit}: ${displayName(user)}`}>
                            <Pencil size={14} aria-hidden="true" />
                          </button>
                        ) : null}
                        {showMembership && membersAccess === 'edit' ? (
                          <button type="button" onClick={() => setEditingMembership(user)} className={smallButtonClass} title={t.users.membershipEdit} aria-label={`${t.users.membershipEdit}: ${displayName(user)}`}>
                            <IdCard size={14} aria-hidden="true" />
                          </button>
                        ) : null}
                        <button type="button" onClick={() => setEditing(user)} className={smallButtonClass} title={t.users.permissions} aria-label={`${t.users.permissions}: ${displayName(user)}`}>
                          <KeyRound size={14} aria-hidden="true" />
                        </button>
                        {manageable ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => toggleActive(user)}
                            className={user.is_active ? dangerButtonClass : smallButtonClass}
                          >
                            <Power size={14} aria-hidden="true" />
                            {user.is_active ? t.users.deactivate : t.users.activate}
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </>
      )}

      {data && pages > 1 ? (
        <nav className="flex items-center justify-between gap-3" aria-label={t.users.searchLabel}>
          <button type="button" className={smallButtonClass} disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            <ChevronLeft size={14} aria-hidden="true" />
            {t.users.prev}
          </button>
          <span className="text-xs font-bold text-stone-600 dark:text-stone-300">{fmt(t.users.page, { page, pages })}</span>
          <button type="button" className={smallButtonClass} disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
            {t.users.next}
            <ChevronRight size={14} aria-hidden="true" />
          </button>
        </nav>
      ) : null}

      {editingIdentity ? (
        <IdentityDialog
          user={editingIdentity}
          isSuperadmin={viewer.role === 'superadmin' && editingIdentity.id !== viewer.id && editingIdentity.role !== 'superadmin'}
          lifecycle={data?.lifecycle?.[editingIdentity.id] ?? null}
          onClose={() => setEditingIdentity(null)}
          onSaved={() => {
            setEditingIdentity(null);
            void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
          }}
        />
      ) : null}

      {editingMembership && data?.membership ? (
        <MembershipDialog
          name={displayName(editingMembership)}
          initial={data.membership[editingMembership.id] ?? { is_member: false, member_since: null, member_position: null }}
          saving={membershipMutation.isPending}
          onClose={() => setEditingMembership(null)}
          onSave={(body) => membershipMutation.mutate({ id: editingMembership.id, body })}
        />
      ) : null}

      {editing && data ? (
        <PermissionsDialog
          user={editing}
          keys={data.permissionKeys}
          viewerPermissions={data.viewer.permissions}
          isSuper={isSuper}
          editable={canManage(editing)}
          saving={mutation.isPending}
          onClose={() => setEditing(null)}
          onSave={(perms) =>
            mutation.mutate({ id: editing.id, patch: { module_permissions: perms } }, { onSuccess: () => setEditing(null) })
          }
          name={displayName(editing)}
          lockedReason={
            editing.id === viewer.id ? t.users.selfHint : !canEdit ? t.states.readOnly : !canManage(editing) ? t.errors.role_hierarchy : null
          }
        />
      ) : null}
    </div>
  );
}

function PermissionsDialog({
  user,
  keys,
  viewerPermissions,
  isSuper,
  editable,
  saving,
  onClose,
  onSave,
  name,
  lockedReason,
}: {
  user: Profile;
  keys: string[];
  viewerPermissions: Record<string, ModuleAccess | null>;
  isSuper: boolean;
  editable: boolean;
  saving: boolean;
  onClose: () => void;
  onSave: (perms: ModulePermissions) => void;
  name: string;
  /** Proč nelze oprávnění měnit (vlastní účet, jen čtení, vyšší role). */
  lockedReason: string | null;
}) {
  const t = useDictionary().admin;
  const moduleName = useModuleName();
  const [perms, setPerms] = useState<ModulePermissions>(user.module_permissions);
  const titleId = React.useId();
  const targetIsSuper = user.role === 'superadmin';
  const canEditMatrix = editable && !targetIsSuper;

  /** Ne-superadmin smí měnit jen klíče do své vlastní úrovně (stejné pravidlo hlídá API). */
  const levelAllowed = (key: string, level: ModuleAccess) => {
    if (isSuper) return true;
    const own = accessRank(viewerPermissions[key]);
    return accessRank(level) <= own && accessRank(user.module_permissions[key]) <= own;
  };

  const setLevel = (key: string, level: ModuleAccess, checked: boolean) => {
    setPerms((prev) => {
      const next = { ...prev };
      if (level === 'view') {
        if (checked) next[key] = next[key] ?? 'view';
        else delete next[key];
      } else if (checked) next[key] = 'edit';
      else if (next[key] === 'edit') next[key] = 'view';
      return next;
    });
  };

  return (
    <Dialog open onClose={onClose} labelledBy={titleId}>
      <div className="p-7 sm:p-10">
        <h2 id={titleId} className="text-2xl font-extrabold tracking-tight text-black dark:text-white">
          {fmt(t.users.permissionsTitle, { name })}
        </h2>
        <div className="mt-4 space-y-3">
          {targetIsSuper ? (
            <Notice tone="info">{t.users.permissionsSuperadmin}</Notice>
          ) : user.role === 'member' ? (
            <Notice tone="info">{t.users.permissionsMember}</Notice>
          ) : (
            <p className="text-sm font-medium text-stone-600 dark:text-stone-300">{t.users.permissionsHint}</p>
          )}
          {!editable && lockedReason ? <Notice tone="info">{lockedReason}</Notice> : null}
        </div>

        <table className="mt-6 w-full text-left text-sm">
          <thead>
            <tr className="border-b-2 border-black text-[11px] font-black uppercase tracking-[0.12em] text-stone-600 dark:border-white dark:text-stone-300">
              <th scope="col" className="py-2">{t.users.moduleCol}</th>
              <th scope="col" className="w-24 py-2 text-center">{t.access.view}</th>
              <th scope="col" className="w-24 py-2 text-center">{t.access.edit}</th>
            </tr>
          </thead>
          <tbody>
            {keys.map((key) => {
              const current = targetIsSuper ? 'edit' : perms[key];
              return (
                <tr key={key} className="border-b border-stone-200 last:border-0 dark:border-stone-800">
                  <th scope="row" className="py-3 font-bold text-black dark:text-white">
                    {moduleName(key)}
                    <span className="ml-2 font-mono text-xs font-medium text-stone-500 dark:text-stone-400">{key}</span>
                  </th>
                  {(['view', 'edit'] as const).map((level) => (
                    <td key={level} className="py-3 text-center">
                      <input
                        type="checkbox"
                        className={checkboxClass}
                        checked={accessRank(current) >= accessRank(level)}
                        disabled={!canEditMatrix || !levelAllowed(key, level)}
                        onChange={(e) => setLevel(key, level, e.target.checked)}
                        aria-label={`${moduleName(key)}: ${t.access[level]}`}
                      />
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>

        <div className="mt-8 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            {t.users.cancel}
          </button>
          {canEditMatrix ? (
            <button type="button" disabled={saving} onClick={() => onSave(perms)} className={primaryButtonClass}>
              {saving ? t.users.saving : t.users.save}
            </button>
          ) : null}
        </div>
      </div>
    </Dialog>
  );
}

/** Členství (Modul 4): status aktivního člena s hlasovacím právem, datum členství a funkce ve spolku. */
function MembershipDialog({
  name,
  initial,
  saving,
  onClose,
  onSave,
}: {
  name: string;
  initial: AdminMembership;
  saving: boolean;
  onClose: () => void;
  onSave: (body: AdminMembership) => void;
}) {
  const t = useDictionary().admin;
  const id = React.useId();
  const [form, setForm] = useState<AdminMembership>(initial);
  return (
    <Dialog open onClose={onClose} labelledBy={`${id}-title`}>
      <form
        className="space-y-6 p-7 sm:p-10"
        onSubmit={(e) => {
          e.preventDefault();
          onSave({ ...form, member_position: form.member_position?.trim() || null });
        }}
      >
        <h2 id={`${id}-title`} className="text-2xl font-extrabold tracking-tight text-black dark:text-white">
          {fmt(t.users.membershipTitle, { name })}
        </h2>
        <label className="flex items-start gap-3 text-sm font-bold text-black dark:text-white">
          <input type="checkbox" className={`${checkboxClass} mt-0.5`} checked={form.is_member} onChange={(e) => setForm((f) => ({ ...f, is_member: e.target.checked }))} />
          <span>
            {t.users.isMember}
            <span className="mt-1 block text-xs font-medium text-stone-500 dark:text-stone-400">{t.users.isMemberHint}</span>
          </span>
        </label>
        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor={`${id}-since`} className={labelClass}>
              {t.users.memberSince}
            </label>
            <input id={`${id}-since`} type="date" value={form.member_since ?? ''} disabled={!form.is_member} onChange={(e) => setForm((f) => ({ ...f, member_since: e.target.value || null }))} className={inputClass} />
          </div>
          <div>
            <label htmlFor={`${id}-position`} className={labelClass}>
              {t.users.memberPosition}
            </label>
            <input
              id={`${id}-position`}
              value={form.member_position ?? ''}
              maxLength={MEMBER_LIMITS.position}
              disabled={!form.is_member}
              onChange={(e) => setForm((f) => ({ ...f, member_position: e.target.value }))}
              aria-describedby={`${id}-position-hint`}
              className={inputClass}
            />
            <p id={`${id}-position-hint`} className="mt-2 text-xs font-medium text-stone-500 dark:text-stone-400">
              {t.users.memberPositionHint}
            </p>
          </div>
        </div>
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            {t.users.cancel}
          </button>
          <button type="submit" disabled={saving} className={primaryButtonClass}>
            {saving ? t.users.saving : t.users.save}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/** Úprava skutečného jména a telefonu (admin / superadmin s oprávněním members/edit). E-mail se mění přes účet uživatele. */
function IdentityDialog({ user, isSuperadmin, lifecycle, onClose, onSaved }: { user: Profile; isSuperadmin: boolean; lifecycle: { scheduled_deletion_at: string | null; days_left: number | null; archived_at: string | null } | null; onClose: () => void; onSaved: () => void }) {
  const t = useDictionary().admin;
  const { showToast } = useToast();
  const id = React.useId();
  const [fullName, setFullName] = useState(user.full_name ?? '');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const life = async (action: 'schedule_deletion' | 'cancel_deletion' | 'archive' | 'unarchive') => {
    if (action === 'schedule_deletion' && !window.confirm(t.users.confirmSchedule)) return;
    setSaving(true);
    try {
      await authFetch(`/api/admin/members/${user.id}/lifecycle`, { method: 'POST', body: JSON.stringify({ action }) });
      showToast(t.users.lifecycleDone, 'success');
      onSaved();
    } catch {
      showToast(t.users.identityError, 'error');
      setSaving(false);
    }
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isRealName(fullName)) return showToast(t.users.identityInvalid, 'error');
    setSaving(true);
    try {
      await authFetch(`/api/admin/members/${user.id}/identity`, { method: 'PATCH', body: JSON.stringify(phone.trim() ? { full_name: fullName.trim(), phone: phone.trim() } : { full_name: fullName.trim() }) });
      showToast(t.users.identitySaved, 'success');
      onSaved();
    } catch {
      showToast(t.users.identityError, 'error');
      setSaving(false);
    }
  };
  return (
    <Dialog open onClose={onClose} labelledBy={`${id}-title`}>
      <form className="space-y-5 p-7 sm:p-10" onSubmit={(e) => void submit(e)}>
        <h2 id={`${id}-title`} className="text-2xl font-extrabold tracking-tight text-black dark:text-white">{fmt(t.users.identityTitle, { name: user.email ?? '' })}</h2>
        <label className={labelClass}>{t.users.identityName}<input className={inputClass} value={fullName} maxLength={120} onChange={(e) => setFullName(e.target.value)} autoComplete="off" /></label>
        <label className={labelClass}>{t.users.identityPhone}<input className={inputClass} type="tel" value={phone} maxLength={30} placeholder={t.users.identityPhoneKeep} onChange={(e) => setPhone(e.target.value)} autoComplete="off" /></label>
        {isSuperadmin ? (
          <div className="space-y-2 rounded-2xl border-2 border-black p-4 dark:border-white">
            <p className="text-xs font-black uppercase tracking-[0.12em] text-black dark:text-white">{t.users.lifecycleTitle}</p>
            {lifecycle?.scheduled_deletion_at ? (
              <button type="button" disabled={saving} onClick={() => void life('cancel_deletion')} className={smallButtonClass}>{t.users.cancelDeletion}</button>
            ) : (
              <button type="button" disabled={saving || !!lifecycle?.archived_at} onClick={() => void life('schedule_deletion')} className={dangerButtonClass}>{t.users.scheduleDeletion}</button>
            )}{' '}
            <button type="button" disabled={saving} onClick={() => void life(lifecycle?.archived_at ? 'unarchive' : 'archive')} className={smallButtonClass}>{lifecycle?.archived_at ? t.users.unarchive : t.users.archive}</button>
          </div>
        ) : null}
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className={secondaryButtonClass}>{t.users.cancel}</button>
          <button type="submit" disabled={saving} className={primaryButtonClass}>{saving ? t.users.saving : t.users.save}</button>
        </div>
      </form>
    </Dialog>
  );
}
