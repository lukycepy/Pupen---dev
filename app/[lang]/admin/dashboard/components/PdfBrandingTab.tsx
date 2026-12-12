'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Stamp, Upload, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authJson } from '@/lib/http/auth-fetch';
import AdminModuleHeader from './ui/AdminModuleHeader';
import AdminPanel from './ui/AdminPanel';

type Data = { attach: boolean; stampUrl: string | null; signatureUrl: string | null };

/** Nastavení dokumentů: razítko a podpis spolku (privátní úložiště) + přepínač vkládání do PDF potvrzení. */
export default function PdfBrandingTab({ readOnly }: { readOnly?: boolean }) {
  const t = (useDictionary() as unknown as { pdfBranding: Record<string, string> }).pdfBranding;
  const { showToast } = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin_pdf_branding'], queryFn: () => authJson<Data>('/api/admin/pdf-branding') });
  const [busy, setBusy] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin_pdf_branding'] });
  const fail = (e: unknown) => {
    const c = e instanceof Error ? e.message : 'Error';
    showToast(t[`err_${c}`] || c, 'error');
  };

  const upload = async (kind: 'stamp' | 'signature', file: File | null) => {
    if (!file) return;
    setBusy(true);
    try {
      const { data } = await supabase.auth.getSession();
      const fd = new FormData();
      fd.set('kind', kind);
      fd.set('file', file);
      const res = await fetch('/api/admin/pdf-branding', { method: 'POST', headers: { Authorization: `Bearer ${data.session?.access_token || ''}` }, body: fd });
      if (!res.ok) throw new Error(String((await res.json().catch(() => ({})))?.error || res.status));
      await refresh();
      showToast(t.uploaded, 'success');
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const remove = async (kind: 'stamp' | 'signature') => {
    setBusy(true);
    try {
      await authJson(`/api/admin/pdf-branding?kind=${kind}`, { method: 'DELETE' });
      await refresh();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const toggle = async (attach: boolean) => {
    setBusy(true);
    try {
      await authJson('/api/admin/pdf-branding', { method: 'PUT', json: { attach } });
      await refresh();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const slot = (kind: 'stamp' | 'signature', url: string | null) => (
    <div className="space-y-3 rounded-2xl border border-stone-200 p-4">
      <div className="text-xs font-black uppercase tracking-widest">{kind === 'stamp' ? t.stamp : t.signature}</div>
      <div className="flex h-36 items-center justify-center rounded-xl bg-[repeating-conic-gradient(#f5f5f4_0_25%,#fff_0_50%)] bg-[length:16px_16px]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {url ? <img src={url} alt="" className="max-h-32 max-w-full object-contain" /> : <span className="text-xs text-stone-400">{t.none}</span>}
      </div>
      {!readOnly ? (
        <div className="flex gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-stone-300 px-3 py-2 text-[10px] font-black uppercase tracking-widest">
            <Upload size={12} /> {t.upload}
            <input type="file" accept="image/png,image/svg+xml" className="hidden" disabled={busy} onChange={(e) => { void upload(kind, e.target.files?.[0] || null); e.target.value = ''; }} />
          </label>
          {url ? <button type="button" className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 px-3 py-2 text-[10px] font-black uppercase tracking-widest text-red-700" disabled={busy} onClick={() => void remove(kind)}><Trash2 size={12} /> {t.remove}</button> : null}
        </div>
      ) : null}
    </div>
  );

  return (
    <div className="space-y-6">
      <AdminModuleHeader title={t.title} description={t.description} />
      <AdminPanel className="space-y-4 p-6">
        <h3 className="flex items-center gap-2 text-xs font-black uppercase tracking-widest"><Stamp size={14} /> {t.imagesTitle}</h3>
        <p className="text-sm text-stone-600">{t.imagesHint}</p>
        <div className="grid gap-4 md:grid-cols-2">
          {slot('stamp', q.data?.stampUrl || null)}
          {slot('signature', q.data?.signatureUrl || null)}
        </div>
        <label className="flex items-center gap-3 text-sm font-bold">
          <input type="checkbox" className="h-5 w-5 accent-green-600" checked={!!q.data?.attach} disabled={readOnly || busy || !q.data} onChange={(e) => void toggle(e.target.checked)} />
          {t.attachToggle}
        </label>
        <p className="text-xs text-stone-500">{t.attachHint}</p>
      </AdminPanel>
    </div>
  );
}
