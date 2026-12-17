'use client';

import React, { useId, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { UserPlus } from 'lucide-react';
import Notice from '@/app/components/ui/Notice';
import { inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authFetch } from '@/lib/auth-fetch';
import { BULK_MAX, type BulkRow } from '@/lib/bulk-users';
import { fmt } from '@/lib/format';
import type { Role } from '@/lib/rbac';
import { useAdminErrorMessage } from '../useAdminErrorMessage';

type Result = { email: string; status: 'created' | 'exists' | 'invalid' | 'failed' };

/** Hromadné přidání uživatelů: vložený seznam, kontrola skutečných jmen, výchozí role a členství, pozvánky e-mailem. */
export default function BulkInvite({ roles }: { roles: Role[] }) {
  const dict = useDictionary();
  const t = dict.admin.bulkInvite;
  const lang = useLang();
  const id = useId();
  const { showToast } = useToast();
  const errorMessage = useAdminErrorMessage();
  const queryClient = useQueryClient();
  const [text, setText] = useState('');
  const [role, setRole] = useState<Role>('member');
  const [membership, setMembership] = useState<'none' | 'regular'>('none');
  const [rows, setRows] = useState<BulkRow[] | null>(null);
  const [results, setResults] = useState<Result[] | null>(null);
  const [busy, setBusy] = useState(false);

  const call = async (dry_run: boolean) => {
    setBusy(true);
    try {
      const body = JSON.stringify({ text, role, membership, lang, dry_run });
      if (dry_run) {
        const r = await authFetch<{ rows: BulkRow[] }>('/api/admin/users/bulk', { method: 'POST', body });
        setRows(r.rows);
        setResults(null);
      } else {
        const r = await authFetch<{ results: Result[] }>('/api/admin/users/bulk', { method: 'POST', body });
        setResults(r.results);
        void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
        showToast(fmt(t.done, { count: r.results.filter((x) => x.status === 'created').length }), 'success');
      }
    } catch (error) {
      showToast(errorMessage(error), 'error');
    }
    setBusy(false);
  };

  const valid = rows?.filter((r) => !r.error).length ?? 0;
  return (
    <details className="rounded-[2rem] border-2 border-black p-5 dark:border-white">
      <summary className="flex cursor-pointer items-center gap-2 text-sm font-extrabold text-black dark:text-white">
        <UserPlus size={16} aria-hidden="true" />
        {t.title}
      </summary>
      <div className="mt-4 space-y-4">
        <p className="text-sm font-medium text-black dark:text-white">{fmt(t.hint, { max: BULK_MAX })}</p>
        <label htmlFor={`${id}-text`} className={labelClass}>
          {t.list}
          <textarea id={`${id}-text`} rows={6} value={text} onChange={(e) => { setText(e.target.value); setRows(null); setResults(null); }} placeholder={'jan.novak@student.czu.cz;Jan Novák\nEva Svobodová <eva@example.org>'} className={inputClass} />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label htmlFor={`${id}-role`} className={labelClass}>
            {t.role}
            <select id={`${id}-role`} value={role} onChange={(e) => setRole(e.target.value as Role)} className={inputClass}>
              {roles.map((r) => <option key={r} value={r}>{dict.admin.roles[r]}</option>)}
            </select>
          </label>
          <label htmlFor={`${id}-membership`} className={labelClass}>
            {t.membership}
            <select id={`${id}-membership`} value={membership} onChange={(e) => setMembership(e.target.value as 'none' | 'regular')} className={inputClass}>
              <option value="none">{t.membershipNone}</option>
              <option value="regular">{t.membershipRegular}</option>
            </select>
          </label>
        </div>
        {rows ? (
          <ul className="space-y-1 text-sm text-black dark:text-white">
            {rows.map((r, i) => (
              <li key={`${r.email}-${i}`} className={r.error ? 'font-bold text-red-700 dark:text-red-400' : ''}>
                {r.full_name || '?'} · {r.email}{r.error ? ` · ${t.errors[r.error]}` : ''}
              </li>
            ))}
          </ul>
        ) : null}
        {results ? <Notice tone="info">{results.map((r) => `${r.email}: ${t.status[r.status]}`).join(' · ')}</Notice> : null}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={secondaryButtonClass} disabled={busy || !text.trim()} onClick={() => void call(true)}>{t.check}</button>
          <button type="button" className={primaryButtonClass} disabled={busy || !rows || valid === 0 || !!results} onClick={() => window.confirm(fmt(t.confirm, { count: valid })) && void call(false)}>{fmt(t.invite, { count: valid })}</button>
        </div>
      </div>
    </details>
  );
}
