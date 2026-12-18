'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Notice from '@/app/components/ui/Notice';
import { inputClass, labelClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';
import { WALLET_HERO, safeWalletUrl, type WalletConfig } from '@/lib/wallet-config';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { EditorCard, StatusPill } from './editor';
import { LoadError, Loading } from './shared';

type Data = { config: WalletConfig; google: boolean; apple: boolean; apple_devices: number; queued: number };
type Sync = { google: string; cards: number };

/** Správa šablony členské karty (Google / Apple Wallet, .pkpass) s živým náhledem a hromadnou synchronizací. */
export default function WalletPanel({ canEdit }: { canEdit: boolean }) {
  const t = useDictionary().admin.wallet;
  const errorMessage = useAdminErrorMessage();
  const query = useQuery({ queryKey: ['admin', 'wallet'], queryFn: () => authFetch<Data>('/api/admin/wallet') });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  return <Editor key={JSON.stringify(query.data.config)} data={query.data} canEdit={canEdit} t={t} />;
}

function Editor({ data, canEdit, t }: { data: Data; canEdit: boolean; t: ReturnType<typeof useDictionary>['admin']['wallet'] }) {
  const { showToast } = useToast();
  const errorMessage = useAdminErrorMessage();
  const client = useQueryClient();
  const [c, setC] = useState<WalletConfig>(data.config);
  const [view, setView] = useState<'google' | 'apple'>('google');
  const [uploading, setUploading] = useState(false);
  const set = <K extends keyof WalletConfig>(k: K, v: WalletConfig[K]) => setC((x) => ({ ...x, [k]: v }));
  const show = (k: keyof WalletConfig['show'], v: boolean) => setC((x) => ({ ...x, show: { ...x.show, [k]: v } }));

  const run = useMutation({
    mutationFn: (body: { action: 'save'; config: WalletConfig } | { action: 'sync' }) => authFetch<Sync>('/api/admin/wallet', { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: (r) => {
      showToast(fmt(t.synced, { cards: r.cards, google: (t.googleResult as Record<string, string>)[r.google] ?? r.google }), 'success');
      void client.invalidateQueries({ queryKey: ['admin', 'wallet'] });
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });

  const upload = async (file: File) => {
    setUploading(true);
    try {
      const form = new FormData();
      form.set('file', file);
      const r = await authFetch<{ url: string }>('/api/admin/wallet/hero', { method: 'POST', body: form });
      setC((x) => ({ ...x, hero_url: r.url, hero_enabled: true }));
    } catch (e) {
      showToast(errorMessage(e), 'error');
    } finally {
      setUploading(false);
    }
  };

  const moveLink = (i: number, d: -1 | 1) => setC((x) => {
    const links = [...x.links];
    const j = i + d;
    if (j < 0 || j >= links.length) return x;
    [links[i], links[j]] = [links[j], links[i]];
    return { ...x, links };
  });
  const linksValid = c.links.every((l) => l.title.trim() && safeWalletUrl(l.url));
  const disabled = !canEdit || run.isPending;

  const grid = [
    c.show.status && [t.preview.status, 'AKTIVNÍ – ZAPLACENO'],
    c.show.role && [t.preview.role, 'Řadový člen'],
    c.show.number && [t.preview.number, 'P-7K2M9QXA'],
    c.show.valid_until && [t.preview.valid, '30. 9. 2027'],
  ].filter(Boolean) as string[][];

  return (
    <div className="space-y-6">
      <EditorCard title={t.title} hint={t.hint}>
        <div className="flex flex-wrap gap-2">
          <StatusPill tone={data.google ? 'green' : 'neutral'}>Google Wallet: {data.google ? t.on : t.off}</StatusPill>
          <StatusPill tone={data.apple ? 'green' : 'neutral'}>Apple Wallet / .pkpass: {data.apple ? t.on : t.off}</StatusPill>
          <StatusPill tone="neutral">{fmt(t.devices, { n: data.apple_devices, q: data.queued })}</StatusPill>
        </div>
        {!data.apple ? <Notice tone="info">{t.appleOff}</Notice> : null}
      </EditorCard>

      <EditorCard title={t.previewTitle}>
        <div className="flex gap-2" role="group" aria-label={t.previewTitle}>
          {(['google', 'apple'] as const).map((v) => (
            <button key={v} type="button" aria-pressed={view === v} className={`${smallButtonClass} ${view === v ? 'ring-2 ring-green-600' : ''}`} onClick={() => setView(v)}>{v === 'google' ? 'Google Wallet' : 'Apple Wallet'}</button>
          ))}
        </div>
        <div className={`mx-auto w-full max-w-sm space-y-3 p-5 shadow-lg ${view === 'google' ? 'rounded-3xl' : 'rounded-xl'}`} style={{ background: c.bg, color: c.fg }}>
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/wallet-logo.png" alt="Pupen" width={40} height={40} className="rounded-full" />
            <span className="text-sm font-bold">{c.title}</span>
          </div>
          <p className="text-xl font-extrabold">Jan Novák</p>
          <div className="mx-auto flex h-32 w-32 items-center justify-center rounded-lg bg-white text-xs font-bold text-black">QR · P-7K2M9QXA</div>
          <div className="grid grid-cols-2 gap-2 text-sm">
            {grid.map(([label, value]) => (
              <div key={label}><p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: c.label }}>{label}</p><p className="font-bold">{value}</p></div>
            ))}
          </div>
          {c.hero_enabled && c.hero_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={c.hero_url} alt="" className="w-full rounded-lg object-cover" style={{ aspectRatio: `${WALLET_HERO.width} / ${WALLET_HERO.height}` }} />
          ) : null}
          {c.notice ? <p className="rounded-lg bg-black/20 p-2 text-xs font-bold">{c.notice}</p> : null}
          <p className="text-xs" style={{ color: c.label }}>{c.benefits}</p>
          <ul className="text-xs underline">{c.links.map((l) => <li key={l.title + l.url}>{l.title}</li>)}</ul>
          <p className="text-[10px]" style={{ color: c.label }}>{[c.contact_email, c.contact_phone].filter(Boolean).join(' · ')}</p>
          <p className="text-[10px]" style={{ color: c.label }}>{c.legal}</p>
        </div>
      </EditorCard>

      <EditorCard title={t.styleTitle}>
        <div className="grid gap-3 sm:grid-cols-3">
          {(['bg', 'fg', 'label'] as const).map((k) => (
            <label key={k} className={labelClass}>{t.colors[k]}<input type="color" disabled={disabled} value={c[k]} onChange={(e) => set(k, e.target.value)} className="h-10 w-full rounded-xl border-2 border-black dark:border-white" /></label>
          ))}
        </div>
        <label className={labelClass}>{t.cardTitle}<input disabled={disabled} maxLength={40} value={c.title} onChange={(e) => set('title', e.target.value)} className={inputClass} /></label>
        <fieldset className="flex flex-wrap gap-4 text-sm font-bold text-black dark:text-white">
          <legend className="mb-1 text-xs font-black uppercase tracking-[0.12em]">{t.shown}</legend>
          {(['status', 'role', 'number', 'valid_until'] as const).map((k) => (
            <label key={k} className="flex items-center gap-2"><input type="checkbox" disabled={disabled} checked={c.show[k]} onChange={(e) => show(k, e.target.checked)} />{t.fields[k]}</label>
          ))}
        </fieldset>
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm font-bold text-black dark:text-white"><input type="checkbox" disabled={disabled || !c.hero_url} checked={c.hero_enabled} onChange={(e) => set('hero_enabled', e.target.checked)} />{t.heroShow}</label>
          <label className={labelClass}>{fmt(t.heroUpload, { w: WALLET_HERO.width, h: WALLET_HERO.height })}<input type="file" accept="image/png,image/jpeg" disabled={disabled || uploading} onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ''; }} className={inputClass} /></label>
        </div>
      </EditorCard>

      <EditorCard title={t.textsTitle}>
        <label className={labelClass}>{t.benefits}<textarea disabled={disabled} rows={3} maxLength={400} value={c.benefits} onChange={(e) => set('benefits', e.target.value)} className={inputClass} /></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={labelClass}>{t.contactEmail}<input type="email" disabled={disabled} maxLength={120} value={c.contact_email} onChange={(e) => set('contact_email', e.target.value)} className={inputClass} /></label>
          <label className={labelClass}>{t.contactPhone}<input type="tel" disabled={disabled} maxLength={30} value={c.contact_phone} onChange={(e) => set('contact_phone', e.target.value)} className={inputClass} /></label>
        </div>
        <label className={labelClass}>{t.notice}<input disabled={disabled} maxLength={200} value={c.notice} onChange={(e) => set('notice', e.target.value)} className={inputClass} /></label>
        <label className={labelClass}>{t.legal}<textarea disabled={disabled} rows={2} maxLength={300} value={c.legal} onChange={(e) => set('legal', e.target.value)} className={inputClass} /></label>
      </EditorCard>

      <EditorCard title={t.linksTitle}>
        {c.links.map((l, i) => (
          <div key={i} className="flex flex-wrap items-end gap-2">
            <label className={`${labelClass} flex-1`}>{t.linkTitle}<input disabled={disabled} maxLength={60} value={l.title} onChange={(e) => set('links', c.links.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} className={inputClass} /></label>
            <label className={`${labelClass} flex-[2]`}>URL (https)<input disabled={disabled} maxLength={300} value={l.url} aria-invalid={!!l.url && !safeWalletUrl(l.url)} onChange={(e) => set('links', c.links.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} className={inputClass} /></label>
            <button type="button" className={smallButtonClass} disabled={disabled || i === 0} onClick={() => moveLink(i, -1)} aria-label={t.up}>↑</button>
            <button type="button" className={smallButtonClass} disabled={disabled || i === c.links.length - 1} onClick={() => moveLink(i, 1)} aria-label={t.down}>↓</button>
            <button type="button" className={smallButtonClass} disabled={disabled} onClick={() => set('links', c.links.filter((_, j) => j !== i))}>{t.remove}</button>
          </div>
        ))}
        {c.links.length < 8 ? <button type="button" className={smallButtonClass} disabled={disabled} onClick={() => set('links', [...c.links, { title: '', url: 'https://' }])}>{t.addLink}</button> : null}
      </EditorCard>

      {canEdit ? (
        <div className="flex flex-wrap gap-3">
          <button type="button" className={smallButtonClass} disabled={disabled || !linksValid} onClick={() => run.mutate({ action: 'save', config: c })}>{t.saveSync}</button>
          <button type="button" className={smallButtonClass} disabled={disabled} onClick={() => window.confirm(t.syncConfirm) && run.mutate({ action: 'sync' })}>{t.syncOnly}</button>
        </div>
      ) : null}
    </div>
  );
}
