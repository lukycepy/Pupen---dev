'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, Plus, Power, Save, ShieldAlert, ToggleLeft } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authJson } from '@/lib/http/auth-fetch';
import { ipMatchesList, isLoopbackIp, parseIpList, type IpSchedule } from '@/lib/security/ip-whitelist';
import { MODULE_VISIBILITIES, type ModuleVisibility } from '@/lib/site/modules';
import AdminModuleHeader from './ui/AdminModuleHeader';
import AdminPanel from './ui/AdminPanel';
import IpRequestsPanel from './IpRequestsPanel';
import WalletStatusPanel from './WalletStatusPanel';
import PiAdminPanel from './PiAdminPanel';
import IpScheduleFields, { DEFAULT_SCHEDULE_DRAFT, draftToSchedule, scheduleToDraft } from './IpScheduleFields';

type Data = {
  currentIp: string | null;
  sandbox: boolean;
  whitelist: { enabled: boolean; ips: string[]; envEnabled: boolean; envIps: string[]; schedule: IpSchedule; updated_at: string | null; updated_by: string | null };
  modules: Array<{ id: string; label: { cs: string; en: string }; visibility: ModuleVisibility }>;
  aiKillSwitch?: { env: boolean; active: boolean };
};

const input = 'w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm dark:bg-black dark:border-white/30';
const btn = 'inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[10px] font-black uppercase tracking-widest transition disabled:opacity-50 border border-stone-300';

/** Nastavení → Provoz a moduly: IP whitelist sandboxu a centrální viditelnost modulů (feature flags). */
export default function PlatformTab({ lang }: { lang: string }) {
  const t = (useDictionary() as unknown as { platformSettings: Record<string, string> }).platformSettings;
  const { showToast } = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin_platform'], queryFn: () => authJson<Data>('/api/admin/platform') });
  const [busy, setBusy] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [ipsText, setIpsText] = useState('');
  const [schedule, setSchedule] = useState(DEFAULT_SCHEDULE_DRAFT);
  const [modules, setModules] = useState<Record<string, ModuleVisibility>>({});

  useEffect(() => {
    if (!q.data) return;
    setEnabled(q.data.whitelist.enabled);
    setIpsText(q.data.whitelist.ips.join('\n'));
    setSchedule(scheduleToDraft(q.data.whitelist.schedule));
    setModules(Object.fromEntries(q.data.modules.map((m) => [m.id, m.visibility])));
  }, [q.data]);

  const ips = useMemo(() => parseIpList(ipsText), [ipsText]);
  const myIp = q.data?.currentIp || null;
  const myIpListed = isLoopbackIp(myIp) || ipMatchesList(myIp, [...ips, ...(q.data?.whitelist.envIps || [])]);
  const canEnable = myIpListed && ips.length > 0;

  const save = async (payload: Record<string, unknown>) => {
    setBusy(true);
    try {
      await authJson('/api/admin/platform', { method: 'PUT', json: payload });
      await qc.invalidateQueries({ queryKey: ['admin_platform'] });
      showToast(t.saved, 'success');
    } catch (e) {
      const code = e instanceof Error ? e.message : 'Error';
      showToast(t[`err_${code}`] || code, 'error');
    } finally {
      setBusy(false);
    }
  };

  const visLabel = (v: ModuleVisibility) => (v === 'public' ? t.visPublic : v === 'members_only' ? t.visMembers : t.visHidden);

  return (
    <div className="space-y-6">
      <AdminModuleHeader title={t.title} description={t.description} />

      <AdminPanel className="space-y-3 border-red-200 p-6 dark:border-red-900">
        <h3 className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-red-700 dark:text-red-400"><Power size={14} /> {t.aiKillTitle}</h3>
        <p className="text-sm text-stone-600 dark:text-stone-300">{t.aiKillDesc}</p>
        {q.data?.aiKillSwitch?.env ? <p className="rounded-xl bg-red-50 p-3 text-xs font-bold text-red-700 dark:bg-red-950/40 dark:text-red-300">{t.aiKillEnv}</p> : null}
        {q.data?.aiKillSwitch?.active ? (
          <p className="text-sm font-bold text-green-700 dark:text-green-400">✓ {t.aiKillActive}</p>
        ) : (
          <button
            type="button"
            disabled={busy}
            className={`${btn} bg-red-600 text-white hover:bg-red-700`}
            onClick={() => {
              if (window.confirm(t.aiKillConfirm)) void save({ aiKillSwitch: true });
            }}
          >
            <Power size={14} /> {t.aiKillButton}
          </button>
        )}
      </AdminPanel>

      <WalletStatusPanel lang={lang === 'en' ? 'en' : 'cs'} />
      <PiAdminPanel />

      <AdminPanel className="space-y-4 p-6">
        <h3 className="flex items-center gap-2 text-xs font-black uppercase tracking-widest"><Lock size={14} /> {t.ipTitle}</h3>
        <p className="text-sm text-stone-600 dark:text-stone-300">{t.ipDesc}</p>
        {!q.data?.sandbox ? <p className="rounded-xl bg-stone-100 p-3 text-xs font-bold text-stone-600 dark:bg-stone-900">{t.ipNotSandbox}</p> : null}
        <div className="rounded-xl bg-green-50 p-3 text-sm dark:bg-green-950/40">
          {t.ipYours}: <code className="font-black">{myIp || '–'}</code>{' '}
          {myIpListed ? <span className="font-bold text-green-700">✓ {t.ipListed}</span> : <span className="font-bold text-red-600">{t.ipNotListed}</span>}
          {myIp && !myIpListed ? (
            <button type="button" className={`${btn} ml-2`} onClick={() => setIpsText((v) => `${v.trim()}\n${myIp}`.trim())}><Plus size={12} /> {t.ipAddMine}</button>
          ) : null}
        </div>
        <label className="block text-xs font-bold">{t.ipListLabel}
          <textarea className={`${input} mt-1 min-h-[120px] font-mono`} value={ipsText} onChange={(e) => setIpsText(e.target.value)} placeholder={'203.0.113.10\n198.51.100.0/24'} />
        </label>
        <p className="text-xs text-stone-500">{t.ipListHint} {q.data?.whitelist.envIps.length ? `${t.ipEnvIps}: ${q.data.whitelist.envIps.join(', ')}` : ''}</p>
        <label className="flex items-center gap-2 text-sm font-bold">
          <input type="checkbox" checked={enabled} disabled={!enabled && !canEnable} onChange={(e) => setEnabled(e.target.checked)} />
          {t.ipEnable}
        </label>
        {!canEnable ? <p className="flex items-center gap-2 text-xs font-bold text-amber-700"><ShieldAlert size={14} /> {t.ipEnableBlocked}</p> : null}
        <IpScheduleFields
          lang={lang}
          t={t}
          value={schedule}
          onChange={setSchedule}
          enabled={enabled}
          envForced={!!q.data?.whitelist.envEnabled}
        />
        {q.data?.whitelist.envEnabled ? <p className="text-xs font-bold text-amber-700">{t.ipEnvForced}</p> : null}
        <button type="button" disabled={busy || (enabled && !canEnable)} className={`${btn} bg-green-600 text-white`} onClick={() => void save({ whitelist: { enabled, ips, schedule: draftToSchedule(schedule) } })}>
          <Save size={14} /> {t.save}
        </button>
        <IpRequestsPanel lang={lang} t={t} />
      </AdminPanel>

      <AdminPanel className="space-y-4 p-6">
        <h3 className="flex items-center gap-2 text-xs font-black uppercase tracking-widest"><ToggleLeft size={14} /> {t.modulesTitle}</h3>
        <p className="text-sm text-stone-600 dark:text-stone-300">{t.modulesDesc}</p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[10px] font-black uppercase tracking-widest text-stone-500">
                <th className="py-2">{t.module}</th>
                {MODULE_VISIBILITIES.map((v) => <th key={v} className="py-2 text-center">{visLabel(v)}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {(q.data?.modules || []).map((m) => (
                <tr key={m.id}>
                  <td className="py-3 font-bold">{lang === 'en' ? m.label.en : m.label.cs}</td>
                  {MODULE_VISIBILITIES.map((v) => (
                    <td key={v} className="py-3 text-center">
                      <input
                        type="radio"
                        name={`mod_${m.id}`}
                        aria-label={`${lang === 'en' ? m.label.en : m.label.cs}: ${visLabel(v)}`}
                        checked={modules[m.id] === v}
                        onChange={() => setModules((p) => ({ ...p, [m.id]: v }))}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-stone-500">{t.modulesHint}</p>
        <button type="button" disabled={busy} className={`${btn} bg-green-600 text-white`} onClick={() => void save({ modules })}>
          <Save size={14} /> {t.save}
        </button>
      </AdminPanel>
    </div>
  );
}
