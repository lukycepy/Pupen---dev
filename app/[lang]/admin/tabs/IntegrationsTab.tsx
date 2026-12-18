'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Notice from '@/app/components/ui/Notice';
import { inputClass, labelClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { fmt } from '@/lib/format';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authFetch } from '@/lib/auth-fetch';
import { API_SCOPES, WEBHOOK_EVENTS, WEBHOOK_KINDS, type IntegrationsConfig, type Rate } from '@/lib/integrations';
import { downloadWithAuth } from '@/lib/office-client';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { EditorCard, StatusPill } from './editor';
import { LoadError, Loading, formatDateTime } from './shared';
import WalletPanel from './WalletPanel';

type Data = {
  config: IntegrationsConfig;
  keys: { id: string; name: string; prefix: string; scopes: string[]; last_used_at: string | null; revoked_at: string | null }[];
  hooks: { id: string; kind: (typeof WEBHOOK_KINDS)[number]; target: string; events: string[] }[];
  deliveries: { id: string; event: string; attempts: number; done_at: string | null; error: string; created_at: string }[];
  posts: { id: string; title: string; canva_url: string }[];
  status: { key: string; ok: boolean }[];
  system: { diskUsedPct: number | null; ramUsedPct: number; state: 'ok' | 'warn' };
  appleCert: { state: 'off' | 'ok' | 'soon' | 'expired' | 'error'; daysLeft: number | null; expires: string | null };
  backup: { state: 'none' | 'ok' | 'stale' | 'failed' | 'small'; ageHours: number | null; sizeBytes: number | null };
};

const box = 'flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-black p-3 text-sm font-medium text-black dark:border-white dark:text-white';

export default function IntegrationsTab({ canEdit }: { canEdit: boolean }) {
  const t = useDictionary().admin.integrations;
  const lang = useLang();
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const client = useQueryClient();
  const [shown, setShown] = useState('');
  const query = useQuery({ queryKey: ['admin', 'integrations'], queryFn: () => authFetch<Data>('/api/admin/integrations') });
  const rates = useQuery({ queryKey: ['admin', 'integrations', 'rates'], queryFn: () => authFetch<{ rates: Rate[] }>('/api/admin/integrations?export=rates'), enabled: false });
  const mutation = useMutation({
    mutationFn: (body: unknown) => authFetch<{ key?: string; secret?: string }>('/api/admin/integrations', { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: (r) => {
      showToast(t.saved, 'success');
      setShown(r.key ?? r.secret ?? '');
      void client.invalidateQueries({ queryKey: ['admin', 'integrations'] });
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  const d = query.data;
  const busy = mutation.isPending;
  const post = (body: unknown) => mutation.mutate(body);
  const form = (make: (f: FormData) => unknown) => (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const el = e.currentTarget;
    mutation.mutate(make(new FormData(el)), { onSuccess: () => el.reset() });
  };

  return (
    <div className="space-y-6">
      {shown ? <Notice tone="info">{t.shownOnce} <code className="break-all">{shown}</code></Notice> : null}
      <EditorCard title={t.statusTitle} hint={t.statusHint}>
        <div className="flex flex-wrap gap-2">
          {d.status.map((s) => <StatusPill key={s.key} tone={s.ok ? 'green' : 'neutral'}>{(t.services as Record<string, string>)[s.key]}: {s.ok ? t.set : t.unset}</StatusPill>)}
        </div>
        <p role={d.system.state === 'warn' ? 'alert' : undefined} className="text-sm font-bold text-black dark:text-white">{t.system}: {fmt(t.systemValue, { disk: d.system.diskUsedPct === null ? '?' : String(d.system.diskUsedPct), ram: String(d.system.ramUsedPct) })}{d.system.state === 'warn' ? ` · ${t.systemWarn}` : ''}</p>
        <p role={d.appleCert.state === 'soon' || d.appleCert.state === 'expired' || d.appleCert.state === 'error' ? 'alert' : undefined} className="text-sm font-bold text-black dark:text-white">{t.appleCert}: {(t.appleCertStates as Record<string, string>)[d.appleCert.state]}{d.appleCert.expires ? ` · ${fmt(t.appleCertUntil, { date: d.appleCert.expires, days: String(d.appleCert.daysLeft) })}` : ''}</p>
        <p role={d.backup.state === 'ok' || d.backup.state === 'none' ? undefined : 'alert'} className="text-sm font-bold text-black dark:text-white">{t.backupCheck}: {(t.backupStates as Record<string, string>)[d.backup.state]}{d.backup.ageHours !== null ? ` · ${fmt(t.backupAge, { hours: String(d.backup.ageHours) })}` : ''}{d.backup.sizeBytes !== null ? ` · ${Math.max(1, Math.round(d.backup.sizeBytes / 1024))} kB` : ''}</p>
        <p className="flex gap-3 text-sm font-bold text-black underline dark:text-white"><Link href={`/${lang}/stav`}>{t.statusPage}</Link><Link href={`/${lang}/videa`}>{t.videosPage}</Link></p>
      </EditorCard>

      <WalletPanel canEdit={canEdit} />

      <Config key={JSON.stringify(d.config)} initial={d.config} busy={busy} canEdit={canEdit} onSave={(config) => post({ action: 'config', config })} />

      <EditorCard title={t.keysTitle} hint={t.keysHint}>
        {d.keys.map((k) => (
          <div key={k.id} className={box}>
            <span><strong>{k.name}</strong> · {k.prefix}… · {k.scopes.join(', ')} · {k.revoked_at ? t.revoked : k.last_used_at ? formatDateTime(k.last_used_at, lang) : t.unused}</span>
            {canEdit && !k.revoked_at ? <button type="button" className={smallButtonClass} disabled={busy} onClick={() => window.confirm(t.confirm) && post({ action: 'key_revoke', id: k.id })}>{t.revoke}</button> : null}
          </div>
        ))}
        {canEdit ? (
          <form className="space-y-2" onSubmit={form((f) => ({ action: 'key_create', name: f.get('name'), scopes: f.getAll('scope') }))}>
            <label className={labelClass}>{t.keyName}<input name="name" required maxLength={80} className={inputClass} /></label>
            {API_SCOPES.map((s) => <label key={s} className="flex gap-2 text-sm font-medium text-black dark:text-white"><input type="checkbox" name="scope" value={s} />{s}</label>)}
            <button type="submit" className={smallButtonClass} disabled={busy}>{t.create}</button>
          </form>
        ) : null}
      </EditorCard>

      <EditorCard title={t.hooksTitle} hint={t.hooksHint}>
        {d.hooks.map((h) => (
          <div key={h.id} className={box}>
            <span className="break-all"><strong>{t.kinds[h.kind]}</strong> {h.target} · {h.events.join(', ')}</span>
            {canEdit ? <button type="button" className={smallButtonClass} disabled={busy} onClick={() => window.confirm(t.confirm) && post({ action: 'hook_delete', id: h.id })}>{t.delete}</button> : null}
          </div>
        ))}
        {canEdit ? (
          <form className="space-y-2" onSubmit={form((f) => ({ action: 'hook_create', kind: f.get('kind'), target: f.get('target'), events: f.getAll('event') }))}>
            <label className={labelClass}>{t.kind}<select name="kind" className={inputClass}>{WEBHOOK_KINDS.map((k) => <option key={k} value={k}>{t.kinds[k]}</option>)}</select></label>
            <label className={labelClass}>{t.target}<input name="target" maxLength={500} className={inputClass} /></label>
            {WEBHOOK_EVENTS.map((ev) => <label key={ev} className="flex gap-2 text-sm font-medium text-black dark:text-white"><input type="checkbox" name="event" value={ev} />{ev}</label>)}
            <button type="submit" className={smallButtonClass} disabled={busy}>{t.create}</button>
          </form>
        ) : null}
        {d.deliveries.map((x) => <p key={x.id} className="text-xs text-black dark:text-white">{formatDateTime(x.created_at, lang)} · {x.event} · {x.done_at ? t.delivered : `${x.attempts}× ${x.error}`}</p>)}
      </EditorCard>

      <EditorCard title={t.canvaTitle}>
        {d.posts.length ? null : <p className="text-sm text-black dark:text-white">{t.nothing}</p>}
        {d.posts.slice(0, 15).map((p) => (
          <form key={`${p.id}:${p.canva_url}`} className={box} onSubmit={(e) => { e.preventDefault(); post({ action: 'canva', id: p.id, url: new FormData(e.currentTarget).get('url') }); }}>
            <span>{p.title} {p.canva_url ? <a href={p.canva_url} target="_blank" rel="noopener noreferrer" className="underline">Canva</a> : null}</span>
            <span className="flex gap-2"><input name="url" aria-label={`Canva: ${p.title}`} defaultValue={p.canva_url} placeholder="https://www.canva.com/…" className={inputClass} />{canEdit ? <button type="submit" className={smallButtonClass} disabled={busy}>{t.save}</button> : null}</span>
          </form>
        ))}
      </EditorCard>

      <EditorCard title={t.dataTitle} hint={t.dataHint}>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={smallButtonClass} onClick={() => void downloadWithAuth('/api/admin/integrations?export=attendance', 'ucast.csv')}>{t.exportAttendance}</button>
          <button type="button" className={smallButtonClass} onClick={() => void rates.refetch()}>{t.loadRates}</button>
        </div>
        {rates.data ? <p className="text-sm text-black dark:text-white">{rates.data.rates.length ? rates.data.rates.filter((r) => ['EUR', 'USD', 'GBP', 'PLN', 'CHF'].includes(r.code)).map((r) => `${r.amount} ${r.code} = ${r.rate} Kč`).join(' · ') : t.nothing}</p> : null}
      </EditorCard>
    </div>
  );
}

function Config({ initial, busy, canEdit, onSave }: { initial: IntegrationsConfig; busy: boolean; canEdit: boolean; onSave: (c: IntegrationsConfig) => void }) {
  const t = useDictionary().admin.integrations;
  const [config, setConfig] = useState(initial);
  return (
    <EditorCard title={t.settingsTitle}>
      {(['public_api', 'czu_verification', 'meta_publish'] as const).map((k) => (
        <label key={k} className="flex gap-2 text-sm font-bold text-black dark:text-white"><input type="checkbox" disabled={!canEdit} checked={config[k]} onChange={(e) => setConfig({ ...config, [k]: e.target.checked })} />{t.toggles[k]}</label>
      ))}
      <label className={labelClass}>{t.youtube}<input className={inputClass} disabled={!canEdit} value={config.youtube_channel} onChange={(e) => setConfig({ ...config, youtube_channel: e.target.value.trim() })} /></label>
      {canEdit ? <button type="button" className={smallButtonClass} disabled={busy} onClick={() => onSave(config)}>{t.save}</button> : null}
    </EditorCard>
  );
}
