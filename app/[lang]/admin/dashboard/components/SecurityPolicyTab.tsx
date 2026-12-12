'use client';

import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, KeyRound, Save, UserCheck } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authJson } from '@/lib/http/auth-fetch';
import AdminModuleHeader from './ui/AdminModuleHeader';
import AdminPanel from './ui/AdminPanel';

type Data = { requireAdmin2fa: boolean; auditBackupEmails: string[]; auditRetentionDays: number; auditRetentionLastRunAt: string | null; auditRetentionLastError: string | null; currentAal: string | null };
type Handlers = { max: number; handlers: Array<{ user_id: string; email: string | null; name: string; created_at: string }> };

/** Nastavení → Zabezpečení: politika 2FA, e-maily pro 90denní zálohu audit logu, pověřené osoby schránky. Jen superadmin. */
export default function SecurityPolicyTab({ lang }: { lang: string }) {
  const t = (useDictionary() as unknown as { securityPolicy: Record<string, string> }).securityPolicy;
  const { showToast } = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin_security_settings'], queryFn: () => authJson<Data>('/api/admin/security-settings') });
  const h = useQuery({ queryKey: ['admin_trustbox_handlers'], queryFn: () => authJson<Handlers>('/api/admin/trustbox-anon/handlers') });
  const [emails, setEmails] = useState('');
  const [busy, setBusy] = useState(false);
  const locale = lang === 'en' ? 'en-GB' : 'cs-CZ';

  useEffect(() => {
    if (q.data) setEmails(q.data.auditBackupEmails.join(', '));
  }, [q.data]);

  const save = async (json: Record<string, unknown>) => {
    setBusy(true);
    try {
      await authJson('/api/admin/security-settings', { method: 'PUT', json });
      await qc.invalidateQueries({ queryKey: ['admin_security_settings'] });
      showToast(t.saved, 'success');
    } catch (e) {
      const code = e instanceof Error ? e.message : 'Error';
      showToast(t[`err_${code}`] || code, 'error');
    } finally {
      setBusy(false);
    }
  };
  const revokeHandler = async (userId: string) => {
    setBusy(true);
    try {
      await authJson('/api/admin/trustbox-anon/handlers', { method: 'POST', json: { userId, enabled: false } });
      await qc.invalidateQueries({ queryKey: ['admin_trustbox_handlers'] });
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Error', 'error');
    } finally {
      setBusy(false);
    }
  };

  const btn = 'inline-flex items-center gap-1.5 rounded-xl border border-stone-300 px-3 py-2 text-[10px] font-black uppercase tracking-widest disabled:opacity-50';
  const d = q.data;
  return (
    <div className="space-y-6">
      <AdminModuleHeader title={t.title} description={t.description} />

      <AdminPanel className="space-y-3 p-6">
        <h3 className="flex items-center gap-2 text-xs font-black uppercase tracking-widest"><KeyRound size={14} /> {t.mfaTitle}</h3>
        <p className="text-sm text-stone-600 dark:text-stone-300">{t.mfaDesc}</p>
        <label className="flex items-center gap-3 text-sm font-bold">
          <input type="checkbox" className="h-5 w-5 accent-green-600" checked={!!d?.requireAdmin2fa} disabled={busy || !d} onChange={(e) => void save({ requireAdmin2fa: e.target.checked })} />
          {t.mfaToggle}
        </label>
        {d && d.currentAal !== 'aal2' ? <p className="rounded-xl bg-amber-50 p-3 text-xs font-bold text-amber-800">{t.mfaOwnWarning}</p> : null}
      </AdminPanel>

      <AdminPanel className="space-y-3 p-6">
        <h3 className="flex items-center gap-2 text-xs font-black uppercase tracking-widest"><Archive size={14} /> {t.auditTitle}</h3>
        <p className="text-sm text-stone-600 dark:text-stone-300">{(t.auditDesc || '').replace('{days}', String(d?.auditRetentionDays ?? 90))}</p>
        <label className="block text-[10px] font-black uppercase tracking-widest text-stone-500">{t.auditEmails}</label>
        <input className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm dark:border-white/30 dark:bg-black" value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="predseda@pupen.org, archiv@pupen.org" />
        <button type="button" className={btn} disabled={busy} onClick={() => void save({ auditBackupEmails: emails })}><Save size={12} /> {t.save}</button>
        <p className="text-xs text-stone-500">
          {t.auditLastRun}: {d?.auditRetentionLastRunAt ? new Date(d.auditRetentionLastRunAt).toLocaleString(locale) : '–'}
          {d?.auditRetentionLastError ? <span className="ml-2 font-bold text-red-600">{d.auditRetentionLastError}</span> : null}
        </p>
      </AdminPanel>

      <AdminPanel className="space-y-3 p-6">
        <h3 className="flex items-center gap-2 text-xs font-black uppercase tracking-widest"><UserCheck size={14} /> {t.handlersTitle}</h3>
        <p className="text-sm text-stone-600 dark:text-stone-300">{(t.handlersDesc || '').replace('{max}', String(h.data?.max ?? 2))}</p>
        <ul className="space-y-2">
          {(h.data?.handlers || []).map((x) => (
            <li key={x.user_id} className="flex items-center gap-3 rounded-xl border border-stone-200 p-3 text-sm">
              <span className="flex-1 font-bold">{x.name || x.email || x.user_id}</span>
              <button type="button" className={btn} disabled={busy} onClick={() => void revokeHandler(x.user_id)}>{t.handlerRevoke}</button>
            </li>
          ))}
          {!h.data?.handlers?.length ? <li className="text-xs text-stone-400">{t.handlersEmpty}</li> : null}
        </ul>
      </AdminPanel>
    </div>
  );
}
