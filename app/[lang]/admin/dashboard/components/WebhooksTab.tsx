'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Loader2, Play, Plus, Save, Trash2, X } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authJson } from '@/lib/http/auth-fetch';
import AdminModuleHeader from './ui/AdminModuleHeader';
import AdminPanel from './ui/AdminPanel';

type Endpoint = {
  id: string; name: string; url: string; kind: 'generic' | 'discord'; secret: string | null; events: string[]; is_active: boolean;
  last_status: number | null; last_error: string | null; last_delivery_at: string | null; failure_count: number;
};
type Delivery = { id: string; endpoint_id: string; event: string; ok: boolean; status_code: number | null; error: string | null; duration_ms: number | null; created_at: string };
type DiscordLink = { id: string; label: string; description: string | null; invite_url: string | null; endpoint_id: string | null; mention_role_id: string | null; is_public: boolean; sort_order: number };
type Data = { events: string[]; endpoints: Endpoint[]; deliveries: Delivery[]; discord: DiscordLink[] };

const input = 'w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm dark:bg-black dark:border-white/30';
const btn = 'inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[10px] font-black uppercase tracking-widest transition disabled:opacity-50 border border-stone-300';
const EMPTY_EP = { name: '', url: '', kind: 'generic' as 'generic' | 'discord', events: ['event.published'], is_active: true };
const EMPTY_DC = { label: '', description: '', invite_url: '', endpoint_id: '', mention_role_id: '', is_public: true, sort_order: 0 };

/** Odchozí webhooky (generic s HMAC podpisem / Discord) a odkazy na Discord komunitu. */
export default function WebhooksTab({ readOnly }: { readOnly?: boolean }) {
  const t = useDictionary().integrations as Record<string, string>;
  const { showToast } = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin_integrations'], queryFn: () => authJson<Data>('/api/admin/integrations') });
  const [busy, setBusy] = useState(false);
  const [ep, setEp] = useState<(typeof EMPTY_EP & { id?: string }) | null>(null);
  const [dc, setDc] = useState<(typeof EMPTY_DC & { id?: string }) | null>(null);
  const [secret, setSecret] = useState<string | null>(null);

  const call = async <T,>(payload: Record<string, unknown>, ok?: string) => {
    setBusy(true);
    try {
      const r = await authJson<T>('/api/admin/integrations', { method: 'POST', json: payload });
      await qc.invalidateQueries({ queryKey: ['admin_integrations'] });
      if (ok) showToast(ok, 'success');
      return r;
    } catch (e) {
      const code = e instanceof Error ? e.message : 'Error';
      showToast(t[`err_${code}`] || code, 'error');
      throw e;
    } finally {
      setBusy(false);
    }
  };

  const d = q.data;
  const evLabel = (e: string) => t[`event_${e.replace('.', '_')}`] || e;

  return (
    <div className="space-y-6">
      <AdminModuleHeader title={t.title} description={t.description} />

      {secret ? (
        <AdminPanel className="space-y-2 border-2 border-amber-400 p-5">
          <p className="text-xs font-black uppercase tracking-widest">{t.secretOnce}</p>
          <code className="block break-all rounded-xl bg-stone-100 p-3 text-sm dark:bg-stone-900">{secret}</code>
          <p className="text-xs text-stone-500">{t.signatureHelp}</p>
          <button type="button" className={btn} onClick={() => setSecret(null)}><X size={14} /> {t.close}</button>
        </AdminPanel>
      ) : null}

      <AdminPanel className="space-y-4 p-6">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-xs font-black uppercase tracking-widest">{t.endpoints}</h3>
          {!readOnly && !ep ? <button type="button" className={btn} onClick={() => setEp(EMPTY_EP)}><Plus size={14} /> {t.newEndpoint}</button> : null}
        </div>

        {ep ? (
          <div className="grid gap-3 rounded-2xl bg-stone-50 p-4 dark:bg-stone-900 md:grid-cols-2">
            <label className="text-xs font-bold">{t.name}<input className={input} maxLength={120} value={ep.name} onChange={(e) => setEp({ ...ep, name: e.target.value })} /></label>
            <label className="text-xs font-bold">{t.kind}
              <select className={input} value={ep.kind} onChange={(e) => setEp({ ...ep, kind: e.target.value as 'generic' | 'discord' })}>
                <option value="generic">{t.kindGeneric}</option>
                <option value="discord">Discord</option>
              </select>
            </label>
            <label className="text-xs font-bold md:col-span-2">URL<input className={input} maxLength={1000} placeholder={ep.kind === 'discord' ? 'https://discord.com/api/webhooks/…' : 'https://…'} value={ep.url} onChange={(e) => setEp({ ...ep, url: e.target.value })} /></label>
            <fieldset className="md:col-span-2">
              <legend className="text-xs font-bold">{t.events}</legend>
              <div className="mt-1 flex flex-wrap gap-3">
                {(d?.events || []).map((e) => (
                  <label key={e} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={ep.events.includes(e)} onChange={(x) => setEp({ ...ep, events: x.target.checked ? [...ep.events, e] : ep.events.filter((y) => y !== e) })} />
                    {evLabel(e)}
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" checked={ep.is_active} onChange={(e) => setEp({ ...ep, is_active: e.target.checked })} /> {t.active}</label>
            <p className="text-xs text-stone-500 md:col-span-2">{t.ssrfHint}</p>
            <div className="flex gap-2 md:col-span-2">
              <button type="button" disabled={busy || !ep.name || !ep.url || !ep.events.length} className={`${btn} bg-green-600 text-white`}
                onClick={() => {
                  const { id, ...endpoint } = ep;
                  void call<{ secret?: string }>({ action: 'endpoint_save', id, endpoint }, t.saved).then((r) => { if (r.secret) setSecret(r.secret); setEp(null); }).catch(() => {});
                }}>
                <Save size={14} /> {t.save}
              </button>
              <button type="button" className={btn} onClick={() => setEp(null)}><X size={14} /> {t.cancel}</button>
            </div>
          </div>
        ) : null}

        {q.isLoading ? <Loader2 className="animate-spin text-stone-300" /> : (
          <ul className="divide-y divide-stone-100 text-sm dark:divide-stone-800">
            {(d?.endpoints || []).map((e) => (
              <li key={e.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <b>{e.name}</b> · {e.kind === 'discord' ? 'Discord' : t.kindGeneric} {!e.is_active ? `· ${t.inactive}` : ''}
                  <div className="break-all text-stone-500">{e.url}</div>
                  <div className="text-xs text-stone-500">{e.events.map(evLabel).join(', ')}{e.secret ? ` · ${t.secret}: ${e.secret}` : ''}</div>
                  <div className={`text-xs font-bold ${e.last_error ? 'text-red-600' : 'text-green-700'}`}>
                    {e.last_delivery_at ? `${t.lastDelivery}: ${new Date(e.last_delivery_at).toLocaleString()} · ${e.last_status ?? '–'}${e.last_error ? ` · ${e.last_error}` : ''}` : t.neverDelivered}
                  </div>
                </div>
                {!readOnly ? (
                  <span className="flex shrink-0 flex-wrap gap-2">
                    <button type="button" className={btn} disabled={busy}
                      onClick={() => void call<{ result: { ok: boolean; status: number | null; error: string | null } }>({ action: 'endpoint_test', id: e.id }).then((r) => showToast(r.result.ok ? t.testOk : `${t.testFailed}: ${r.result.error || r.result.status}`, r.result.ok ? 'success' : 'error')).catch(() => {})}>
                      <Play size={14} /> {t.test}
                    </button>
                    <button type="button" className={btn} disabled={busy} onClick={() => setEp({ id: e.id, name: e.name, url: e.url, kind: e.kind, events: e.events, is_active: e.is_active })}>{t.edit}</button>
                    {e.kind === 'generic' ? (
                      <button type="button" className={btn} disabled={busy} onClick={() => void call<{ secret: string }>({ action: 'endpoint_rotate', id: e.id }).then((r) => setSecret(r.secret)).catch(() => {})}><KeyRound size={14} /> {t.rotate}</button>
                    ) : null}
                    <button type="button" className={`${btn} text-red-700`} disabled={busy} onClick={() => { if (window.confirm(t.deleteConfirm)) void call({ action: 'endpoint_delete', id: e.id }).catch(() => {}); }}><Trash2 size={14} /></button>
                  </span>
                ) : null}
              </li>
            ))}
            {!d?.endpoints?.length ? <li className="py-2 text-stone-500">{t.emptyEndpoints}</li> : null}
          </ul>
        )}
      </AdminPanel>

      <AdminPanel className="space-y-4 p-6">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-xs font-black uppercase tracking-widest">{t.discordTitle}</h3>
          {!readOnly && !dc ? <button type="button" className={btn} onClick={() => setDc(EMPTY_DC)}><Plus size={14} /> {t.discordNew}</button> : null}
        </div>
        <p className="text-xs text-stone-500">{t.discordHint}</p>
        {dc ? (
          <div className="grid gap-3 rounded-2xl bg-stone-50 p-4 dark:bg-stone-900 md:grid-cols-2">
            <label className="text-xs font-bold">{t.name}<input className={input} maxLength={120} value={dc.label} onChange={(e) => setDc({ ...dc, label: e.target.value })} /></label>
            <label className="text-xs font-bold">{t.discordInvite}<input className={input} placeholder="https://discord.gg/…" value={dc.invite_url} onChange={(e) => setDc({ ...dc, invite_url: e.target.value })} /></label>
            <label className="text-xs font-bold md:col-span-2">{t.discordDescription}<input className={input} maxLength={500} value={dc.description} onChange={(e) => setDc({ ...dc, description: e.target.value })} /></label>
            <label className="text-xs font-bold">{t.discordEndpoint}
              <select className={input} value={dc.endpoint_id} onChange={(e) => setDc({ ...dc, endpoint_id: e.target.value })}>
                <option value="">–</option>
                {(d?.endpoints || []).filter((e) => e.kind === 'discord').map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
              </select>
            </label>
            <label className="text-xs font-bold">{t.discordRole}<input className={input} inputMode="numeric" value={dc.mention_role_id} onChange={(e) => setDc({ ...dc, mention_role_id: e.target.value.replace(/\D/g, '') })} /></label>
            <label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" checked={dc.is_public} onChange={(e) => setDc({ ...dc, is_public: e.target.checked })} /> {t.discordPublic}</label>
            <div className="flex gap-2 md:col-span-2">
              <button type="button" disabled={busy || !dc.label} className={`${btn} bg-green-600 text-white`} onClick={() => { const { id, ...link } = dc; void call({ action: 'discord_save', id, link }, t.saved).then(() => setDc(null)).catch(() => {}); }}><Save size={14} /> {t.save}</button>
              <button type="button" className={btn} onClick={() => setDc(null)}><X size={14} /> {t.cancel}</button>
            </div>
          </div>
        ) : null}
        <ul className="divide-y divide-stone-100 text-sm dark:divide-stone-800">
          {(d?.discord || []).map((l) => (
            <li key={l.id} className="flex items-center justify-between gap-3 py-3">
              <div><b>{l.label}</b>{!l.is_public ? ` · ${t.hidden}` : ''}<div className="text-stone-500">{l.invite_url || '–'}{l.mention_role_id ? ` · @role ${l.mention_role_id}` : ''}</div></div>
              {!readOnly ? (
                <span className="flex gap-2">
                  <button type="button" className={btn} onClick={() => setDc({ id: l.id, label: l.label, description: l.description || '', invite_url: l.invite_url || '', endpoint_id: l.endpoint_id || '', mention_role_id: l.mention_role_id || '', is_public: l.is_public, sort_order: l.sort_order })}>{t.edit}</button>
                  <button type="button" className={`${btn} text-red-700`} disabled={busy} onClick={() => void call({ action: 'discord_delete', id: l.id }).catch(() => {})}><Trash2 size={14} /></button>
                </span>
              ) : null}
            </li>
          ))}
          {!d?.discord?.length ? <li className="py-2 text-stone-500">{t.discordEmpty}</li> : null}
        </ul>
      </AdminPanel>

      <AdminPanel className="space-y-3 p-6">
        <h3 className="text-xs font-black uppercase tracking-widest">{t.deliveries}</h3>
        <ul className="space-y-1 text-xs">
          {(d?.deliveries || []).map((x) => (
            <li key={x.id} className="flex flex-wrap gap-2">
              <span className={x.ok ? 'font-bold text-green-700' : 'font-bold text-red-600'}>{x.ok ? 'OK' : 'ERR'}</span>
              <span>{new Date(x.created_at).toLocaleString()}</span>
              <span>{evLabel(x.event)}</span>
              <span>{d?.endpoints.find((e) => e.id === x.endpoint_id)?.name || x.endpoint_id}</span>
              <span className="text-stone-500">{x.status_code ?? ''} {x.error || ''} {x.duration_ms != null ? `${x.duration_ms} ms` : ''}</span>
            </li>
          ))}
          {!d?.deliveries?.length ? <li className="text-stone-500">{t.deliveriesEmpty}</li> : null}
        </ul>
      </AdminPanel>
    </div>
  );
}
