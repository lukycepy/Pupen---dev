'use client';

import React, { useId, useState } from 'react';
import { Download, Trash2 } from 'lucide-react';
import FormField from '@/app/components/ui/FormField';
import Notice from '@/app/components/ui/Notice';
import { dangerButtonClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { usePublicSiteSettings } from '@/app/components/site/usePublicSiteSettings';
import { useAuth } from '@/app/context/AuthContext';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { ApiError, authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';
import { ERASE_CONFIRM_PHRASE } from '@/lib/legal';
import { getSupabase } from '@/lib/supabase';

/**
 * Samoobsluha GDPR pro přihlášený účet (SEC-013 export, SEC-014 výmaz). Zobrazí se jen se zapnutou volbou
 * v Admin → Nastavení (CUST-001); jinak stránka odkazuje na e-mail správce (text „rightsHow“).
 */
export default function MyDataPanel() {
  const t = useDictionary().privacy.myData;
  const lang = useLang();
  const { status, profile, signOut } = useAuth();
  const { data: settings } = usePublicSiteSettings();
  const { showToast } = useToast();
  const [busy, setBusy] = useState<'export' | 'erase' | null>(null);
  const [confirm, setConfirm] = useState('');
  const headingId = useId();

  const flags = settings?.gdpr_self_service;
  if (!flags || (!flags.export && !flags.erase) || status !== 'authenticated') return null;

  const download = async () => {
    setBusy('export');
    try {
      const { data } = await getSupabase().auth.getSession();
      const res = await fetch('/api/me/export', {
        headers: data.session?.access_token ? { Authorization: `Bearer ${data.session.access_token}` } : {},
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(String(res.status));
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '')?.[1] ?? 'pupen-data.json';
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
    if (!window.confirm(t.eraseConfirm)) return;
    setBusy('erase');
    try {
      await authFetch('/api/me/erase', { method: 'POST', body: JSON.stringify({ confirm: confirm.trim() }) });
      showToast(t.erased, 'success');
      await signOut();
      window.location.assign(`/${lang}`);
    } catch (error) {
      showToast(error instanceof ApiError && error.code === 'erase_role_blocked' ? t.eraseBlocked : t.error, 'error');
      setBusy(null);
    }
  };

  const blocked = profile?.role === 'admin' || profile?.role === 'superadmin';

  return (
    <section aria-labelledby={headingId} className="rounded-[2rem] border-2 border-black p-6 dark:border-white">
      <h2 id={headingId} className="text-xl font-extrabold tracking-tight text-black dark:text-white">
        {t.title}
      </h2>
      <p className="mt-2 text-sm font-medium text-stone-600 dark:text-stone-300">{t.hint}</p>

      {flags.export ? (
        <div className="mt-5 space-y-2">
          <p className="text-sm text-stone-700 dark:text-stone-300">{t.exportText}</p>
          <button type="button" className={smallButtonClass} disabled={busy !== null} onClick={() => void download()}>
            <Download size={14} aria-hidden="true" />
            {busy === 'export' ? t.working : t.exportButton}
          </button>
        </div>
      ) : null}

      {flags.erase ? (
        <div className="mt-6 space-y-3 border-t-2 border-dashed border-black/40 pt-5 dark:border-white/40">
          <p className="text-sm text-stone-700 dark:text-stone-300">{t.eraseText}</p>
          {blocked ? (
            <Notice tone="info">{t.eraseBlocked}</Notice>
          ) : (
            <>
              <FormField label={fmt(t.eraseLabel, { phrase: ERASE_CONFIRM_PHRASE })} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />
              <button type="button" className={dangerButtonClass} disabled={busy !== null || confirm.trim() !== ERASE_CONFIRM_PHRASE} onClick={() => void erase()}>
                <Trash2 size={14} aria-hidden="true" />
                {busy === 'erase' ? t.working : t.eraseButton}
              </button>
            </>
          )}
        </div>
      ) : null}
    </section>
  );
}
