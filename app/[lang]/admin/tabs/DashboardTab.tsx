'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Boxes, UserX, Users } from 'lucide-react';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import Notice from '@/app/components/ui/Notice';
import { authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';
import { ROLES, type Role } from '@/lib/rbac';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { LoadError, Loading, cardClass, cardTitleClass, formatDateTime } from './shared';

type AuditRow = {
  id: string;
  actor_type: 'user' | 'system';
  actor_email: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  created_at: string;
};

type Overview = {
  users: { total: number; inactive: number; byRole: Record<Role, number> };
  modules: { total: number; enabled: number };
  audit: AuditRow[] | null;
};

export const ADMIN_OVERVIEW_QUERY_KEY = ['admin', 'overview'] as const;

function Stat({ icon: Icon, label, value, sub }: { icon: typeof Users; label: string; value: number; sub?: string }) {
  return (
    <div className={cardClass}>
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl border-2 border-black dark:border-white">
          <Icon size={18} className="text-green-600 dark:text-green-400" aria-hidden="true" />
        </span>
        <span className="text-xs font-black uppercase tracking-[0.12em] text-stone-600 dark:text-stone-300">{label}</span>
      </div>
      <p className="mt-4 text-4xl font-extrabold tracking-tight text-black dark:text-white">
        {value}
        {sub ? <span className="ml-2 text-base font-bold text-stone-500 dark:text-stone-400">{sub}</span> : null}
      </p>
    </div>
  );
}

export default function DashboardTab() {
  const lang = useLang();
  const t = useDictionary().admin;
  const actions = t.auditActions as Record<string, string>;
  const errorMessage = useAdminErrorMessage();
  const query = useQuery({
    queryKey: ADMIN_OVERVIEW_QUERY_KEY,
    queryFn: () => authFetch<Overview>('/api/admin/overview'),
    staleTime: 30_000,
  });

  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  const data = query.data;
  const maxRole = Math.max(1, ...ROLES.map((r) => data.users.byRole[r] ?? 0));

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat icon={Users} label={t.dashboard.usersTotal} value={data.users.total} />
        <Stat icon={UserX} label={t.dashboard.inactiveUsers} value={data.users.inactive} />
        <Stat icon={Boxes} label={t.dashboard.modulesEnabled} value={data.modules.enabled} sub={fmt(t.dashboard.modulesOf, { total: data.modules.total })} />
      </div>

      <div className={cardClass}>
        <h2 className={cardTitleClass}>{t.dashboard.byRoleTitle}</h2>
        <dl className="mt-5 space-y-3">
          {ROLES.map((role) => {
            const count = data.users.byRole[role] ?? 0;
            return (
              <div key={role} className="grid grid-cols-[7rem_1fr_3rem] items-center gap-3 text-sm">
                <dt className="font-bold text-black dark:text-white">{t.roles[role]}</dt>
                <dd className="h-3 overflow-hidden rounded-full border-2 border-black dark:border-white" aria-hidden="true">
                  <div className="h-full bg-green-600 dark:bg-green-500" style={{ width: `${(count / maxRole) * 100}%` }} />
                </dd>
                <dd className="text-right font-black tabular-nums text-black dark:text-white">{count}</dd>
              </div>
            );
          })}
        </dl>
      </div>

      <div className={cardClass}>
        <h2 className={cardTitleClass}>{t.dashboard.auditTitle}</h2>
        <div className="mt-5">
          {data.audit === null ? (
            <Notice tone="info">{t.dashboard.auditRestricted}</Notice>
          ) : data.audit.length === 0 ? (
            <p className="text-sm font-medium text-stone-500 dark:text-stone-400">{t.dashboard.auditEmpty}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[36rem] text-left text-sm">
                <thead>
                  <tr className="border-b-2 border-black text-[11px] font-black uppercase tracking-[0.12em] text-stone-600 dark:border-white dark:text-stone-300">
                    <th scope="col" className="py-2 pr-4">{t.dashboard.colTime}</th>
                    <th scope="col" className="py-2 pr-4">{t.dashboard.colActor}</th>
                    <th scope="col" className="py-2 pr-4">{t.dashboard.colAction}</th>
                    <th scope="col" className="py-2">{t.dashboard.colTarget}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.audit.map((row) => (
                    <tr key={row.id} className="border-b border-stone-200 last:border-0 dark:border-stone-800">
                      <td className="whitespace-nowrap py-3 pr-4 font-medium text-stone-600 dark:text-stone-300">{formatDateTime(row.created_at, lang)}</td>
                      <td className="py-3 pr-4 font-bold text-black dark:text-white">
                        {row.actor_type === 'system' ? t.dashboard.system : row.actor_email || t.dashboard.unknownActor}
                      </td>
                      <td className="py-3 pr-4 text-black dark:text-white">{actions[row.action.replace(/\./g, '_')] ?? row.action}</td>
                      <td className="break-all py-3 font-mono text-xs text-stone-600 dark:text-stone-300">{row.target_id ?? row.target_type ?? ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
