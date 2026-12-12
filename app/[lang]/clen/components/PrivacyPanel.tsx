'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Download, FileCheck, FileText, ShieldCheck, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';

type ConsentState = Record<string, { granted: boolean; policy_version: string; at: string } | null>;
type HistoryRow = { id: string; consent_type: string; policy_version: string; granted: boolean; created_at: string };

async function token() {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token || null;
}

/** Profil → Soukromí: souhlasy (verzované, odvolatelné), export dat (JSON/PDF) a anonymizace účtu. */
export default function PrivacyPanel({ lang }: { lang: string }) {
  const t = (useDictionary() as unknown as { memberPrivacy: Record<string, string> }).memberPrivacy;
  const { showToast } = useToast();
  const [current, setCurrent] = useState<ConsentState>({});
  const [revocable, setRevocable] = useState<string[]>([]);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [policyVersion, setPolicyVersion] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmText, setConfirmText] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const confirmWord = lang === 'en' ? 'DELETE' : 'SMAZAT';

  const load = useCallback(async () => {
    const tk = await token();
    if (!tk) return;
    const res = await fetch('/api/member/gdpr/consents', { headers: { Authorization: `Bearer ${tk}` } });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return;
    setCurrent(j.current || {});
    setRevocable(Array.isArray(j.revocable) ? j.revocable : []);
    setHistory(Array.isArray(j.history) ? j.history : []);
    setPolicyVersion(String(j.policyVersion || ''));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const toggle = async (type: string, granted: boolean) => {
    setBusy(type);
    try {
      const tk = await token();
      const res = await fetch('/api/member/gdpr/consents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tk}` },
        body: JSON.stringify({ consent_type: type, granted }),
      });
      if (!res.ok) throw new Error();
      showToast(granted ? t.consentGranted : t.consentRevoked, 'success');
      await load();
    } catch {
      showToast(t.error, 'error');
    } finally {
      setBusy(null);
    }
  };

  const download = async (format: 'json' | 'pdf') => {
    setBusy(format);
    try {
      const tk = await token();
      const res = await fetch(`/api/member/gdpr/export?format=${format}`, { headers: { Authorization: `Bearer ${tk}` } });
      if (!res.ok) throw new Error();
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = `pupen_gdpr_export_${new Date().toISOString().slice(0, 10)}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      showToast(t.error, 'error');
    } finally {
      setBusy(null);
    }
  };

  const erase = async () => {
    setBusy('delete');
    try {
      const tk = await token();
      const res = await fetch('/api/member/gdpr/delete-account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tk}` },
        body: JSON.stringify({ confirm: confirmText }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j?.error === 'ADMIN_ACCOUNT' ? t.deleteAdminBlocked : t.error);
      showToast(t.deleteDone, 'success');
      await supabase.auth.signOut().catch(() => {});
      window.location.href = `/${lang}`;
    } catch (e) {
      showToast(e instanceof Error && e.message ? e.message : t.error, 'error');
      setBusy(null);
    }
  };

  const btn = 'w-full py-4 rounded-2xl font-bold transition border flex items-center justify-center gap-2 disabled:opacity-50';

  return (
    <div className="space-y-8">
      <section>
        <h2 className="text-2xl font-black mb-2 flex items-center gap-3 text-stone-900 dark:text-stone-100">
          <ShieldCheck /> {t.consentsTitle}
        </h2>
        <p className="text-sm text-stone-600 dark:text-stone-300 font-medium mb-4">
          {t.consentsDesc} {policyVersion ? `(${t.policyVersion}: ${policyVersion})` : ''}{' '}
          <Link href={`/${lang}/ochrana-soukromi`} className="font-bold text-green-700 underline dark:text-green-400">{t.policyLink}</Link>
        </p>
        <ul className="divide-y divide-stone-100 dark:divide-stone-800 rounded-2xl border border-stone-200 dark:border-stone-800">
          {revocable.map((type) => {
            const c = current[type];
            const on = !!c?.granted;
            return (
              <li key={type} className="flex items-center justify-between gap-4 p-4">
                <div>
                  <div className="font-bold text-stone-900 dark:text-stone-100">{t[`type_${type}`] || type}</div>
                  <div className="text-xs text-stone-500">
                    {c ? `${on ? t.statusGranted : t.statusRevoked} · ${new Date(c.at).toLocaleDateString(lang === 'en' ? 'en-GB' : 'cs-CZ')} · v${c.policy_version}` : t.statusNone}
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={on}
                  aria-label={t[`type_${type}`] || type}
                  disabled={busy === type}
                  onClick={() => void toggle(type, !on)}
                  className={`relative h-7 w-12 shrink-0 rounded-full transition ${on ? 'bg-green-600' : 'bg-stone-300 dark:bg-stone-700'}`}
                >
                  <span className={`absolute top-1 h-5 w-5 rounded-full bg-white transition-all ${on ? 'left-6' : 'left-1'}`} />
                </button>
              </li>
            );
          })}
        </ul>
        {history.length ? (
          <details className="mt-3 text-xs text-stone-500">
            <summary className="cursor-pointer font-bold">{t.historyTitle}</summary>
            <ul className="mt-2 space-y-1">
              {history.slice(0, 30).map((h) => (
                <li key={h.id}>
                  {new Date(h.created_at).toLocaleString(lang === 'en' ? 'en-GB' : 'cs-CZ')} · {t[`type_${h.consent_type}`] || h.consent_type} · {h.granted ? t.statusGranted : t.statusRevoked} · v{h.policy_version}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>

      <section className="pt-6 border-t border-stone-100 dark:border-stone-800">
        <h2 className="text-2xl font-black mb-2 flex items-center gap-3 text-stone-900 dark:text-stone-100">
          <FileCheck /> {t.exportTitle}
        </h2>
        <p className="text-sm text-stone-600 dark:text-stone-300 font-medium mb-4">{t.exportDesc}</p>
        <div className="grid md:grid-cols-2 gap-3">
          <button type="button" disabled={!!busy} onClick={() => void download('json')} className={`${btn} bg-white dark:bg-stone-950 text-stone-700 dark:text-stone-200 border-stone-200 dark:border-stone-800 hover:bg-stone-50`}>
            <Download size={18} /> {t.exportJson}
          </button>
          <button type="button" disabled={!!busy} onClick={() => void download('pdf')} className={`${btn} bg-white dark:bg-stone-950 text-stone-700 dark:text-stone-200 border-stone-200 dark:border-stone-800 hover:bg-stone-50`}>
            <FileText size={18} /> {t.exportPdf}
          </button>
        </div>
      </section>

      <section className="pt-6 border-t border-stone-100 dark:border-stone-800">
        <h2 className="text-2xl font-black mb-2 flex items-center gap-3 text-red-700 dark:text-red-300">
          <Trash2 /> {t.deleteTitle}
        </h2>
        <p className="text-sm text-stone-600 dark:text-stone-300 font-medium mb-4">{t.deleteDesc}</p>
        {!deleteOpen ? (
          <button type="button" onClick={() => setDeleteOpen(true)} className={`${btn} bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 border-red-200 dark:border-red-900 hover:bg-red-100`}>
            <Trash2 size={18} /> {t.deleteButton}
          </button>
        ) : (
          <div className="space-y-3 rounded-2xl border-2 border-red-300 p-4 dark:border-red-900">
            <label className="block text-sm font-bold text-stone-800 dark:text-stone-200">
              {(t.deleteConfirmLabel || '').replace('{word}', confirmWord)}
              <input
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                autoComplete="off"
                className="mt-2 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 dark:border-stone-700 dark:bg-black"
              />
            </label>
            <div className="flex gap-2">
              <button type="button" disabled={busy === 'delete' || confirmText.trim().toUpperCase() !== confirmWord} onClick={() => void erase()} className={`${btn} bg-red-600 text-white border-red-600 hover:bg-red-700`}>
                {t.deleteConfirmButton}
              </button>
              <button type="button" onClick={() => { setDeleteOpen(false); setConfirmText(''); }} className={`${btn} border-stone-300`}>
                {t.cancel}
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
