'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { CloudOff, Download, ShieldCheck, X } from 'lucide-react';
import CopyButton from '@/app/components/CopyButton';
import Image from 'next/image';
import Dialog from '@/app/components/ui/Dialog';
import { useDictionary } from '@/app/context/DictionaryContext';
import { buildTicketPdfUrl } from '@/lib/tickets/urls';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { getOfflineTicket, removeOfflineTicket, saveOfflineTicket } from '@/lib/tickets/offline-store';
import { authJson } from '@/lib/http/auth-fetch';

export default function TicketModal({
  open,
  onClose,
  lang,
  title,
  qrToken,
  status,
  expiresAt,
}: {
  open: boolean;
  onClose: () => void;
  lang: string;
  title: string;
  qrToken: string;
  status: string | null;
  expiresAt: string | null;
}) {
  const dict = useDictionary();
  const locale = lang === 'en' ? 'en' : 'cs';
  const dateLocale = ({ cs: 'cs-CZ', en: 'en-US' } as const)[locale];
  const t = dict.memberComponents.ticketModal;
  const statusLabel = useMemo(() => {
    const s = String(status || '').trim();
    if (s === 'confirmed') return t.statusConfirmed;
    if (s === 'reserved') return t.statusReserved;
    if (s === 'waitlist') return t.statusWaitlist;
    if (s === 'cancelled') return t.statusCancelled;
    return s || '—';
  }, [status, t.statusCancelled, t.statusConfirmed, t.statusReserved, t.statusWaitlist]);

  const fallbackPayload = useMemo(() => `${getPublicBaseUrl()}/${locale}/admin/tickets/validate?token=${encodeURIComponent(qrToken)}`, [locale, qrToken]);
  const [signedPayload, setSignedPayload] = useState('');
  const [wallet, setWallet] = useState<{ apple: string | null; google: string | null }>({ apple: null, google: null });
  const payload = signedPayload || fallbackPayload;
  const [qrUrl, setQrUrl] = useState('');
  const [signedReady, setSignedReady] = useState(false);
  const [online, setOnline] = useState(true);
  const [savedOffline, setSavedOffline] = useState(false);
  const to = dict.offlineTickets;
  const [manageBusy, setManageBusy] = useState(false);
  const [manageAvailable, setManageAvailable] = useState(false);
  useEffect(() => {
    if (!open || !qrToken) return;
    let alive = true;
    authJson<{ available: boolean }>(`/api/rsvp/manage/link?qrToken=${encodeURIComponent(qrToken)}`)
      .then((r) => alive && setManageAvailable(r.available === true))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [open, qrToken]);
  const openManage = async () => {
    setManageBusy(true);
    try {
      const r = await authJson<{ url: string }>('/api/rsvp/manage/link', { method: 'POST', json: { qrToken, lang: locale } });
      if (r.url) window.location.href = r.url;
      else setManageBusy(false);
    } catch {
      setManageBusy(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setOnline(navigator.onLine);
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    // Bez signálu ukážeme rovnou uloženou kopii (podepsaný QR z dřívějška).
    const cached = qrToken ? getOfflineTicket(qrToken) : null;
    setSavedOffline(!!cached);
    if (cached && !navigator.onLine) {
      setSignedPayload(cached.payload);
      setQrUrl(cached.qrDataUrl);
    }
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, [open, qrToken]);

  // Podepsaný obsah QR (HMAC) a odkazy do Apple/Google Wallet – podpis umí jen server.
  useEffect(() => {
    if (!open || !qrToken) return;
    let mounted = true;
    (async () => {
      try {
        const resp = await fetch(`/api/rsvp/wallet?token=${encodeURIComponent(qrToken)}&lang=${locale}`, { cache: 'no-store' });
        const json = await resp.json().catch(() => ({}));
        if (!mounted) return;
        if (resp.ok && json?.validateUrl) {
          setSignedPayload(String(json.validateUrl));
          setSignedReady(true);
        }
        setWallet({
          apple: json?.apple?.available && json.apple.url ? String(json.apple.url) : null,
          google: json?.google?.available && json.google.url ? String(json.google.url) : null,
        });
      } catch {}
    })();
    return () => {
      mounted = false;
    };
  }, [open, qrToken, locale]);

  useEffect(() => {
    if (!open) return;
    let mounted = true;
    (async () => {
      try {
        const { default: QRCode } = await import('qrcode');
        const u = await QRCode.toDataURL(payload, { margin: 1, width: 640 });
        if (mounted) setQrUrl(u);
      } catch {
        // Offline se nemusí načíst chunk knihovny – ponecháme uložený QR z offline úložiště.
        if (mounted) setQrUrl((prev) => prev);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [open, payload]);

  // Uložení do zařízení až s podepsaným QR (ten u vstupu projde validací i offline u člena).
  useEffect(() => {
    if (!open || !qrToken || !qrUrl || !signedReady || !signedPayload) return;
    setSavedOffline(saveOfflineTicket({ token: qrToken, title, status, expiresAt, payload: signedPayload, qrDataUrl: qrUrl }));
  }, [open, qrToken, qrUrl, signedReady, signedPayload, title, status, expiresAt]);

  if (!open) return null;

  const downloadQr = () => {
    if (!qrToken) return;
    const a = document.createElement('a');
    a.href = buildTicketPdfUrl(qrToken, locale);
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      overlayClassName="fixed inset-0 z-[10002] flex items-center justify-center p-6 bg-black/60 backdrop-blur-sm"
      panelClassName="relative w-full max-w-lg bg-white rounded-[2.5rem] border border-stone-100 shadow-2xl overflow-hidden"
    >
          <div className="p-6 border-b border-stone-100 flex items-center justify-between">
            <div className="min-w-0">
              <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 mb-1">
                {t.title}
              </div>
              <div className="font-black text-stone-900 truncate">{title}</div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl hover:bg-stone-50 transition text-stone-400"
              aria-label={dict.common.close}
            >
              <X size={18} />
            </button>
          </div>

          <div className="p-8 space-y-6">
            {!online ? (
              <div role="status" className="flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-bold text-amber-900">
                <CloudOff size={16} />
                {savedOffline ? to.offlineShowingSaved : to.offlineNotSaved}
              </div>
            ) : null}
            <div className="bg-stone-50 border border-stone-100 rounded-[2rem] p-6 flex items-center justify-center shadow-inner">
              {qrUrl ? (
                <Image
                  src={qrUrl}
                  alt="Ticket QR"
                  width={256}
                  height={256}
                  unoptimized
                  className="w-64 h-64 rounded-2xl bg-white p-4 border border-stone-100 shadow-sm"
                />
              ) : (
                <div className="w-64 h-64 rounded-2xl bg-white border border-stone-100 flex items-center justify-center text-stone-300 font-black uppercase tracking-widest text-xs">
                  QR
                </div>
              )}
            </div>

            <div className="bg-stone-50 border border-stone-100 rounded-2xl p-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 mb-1">Token</div>
                  <div className="font-black tracking-widest text-stone-900">{qrToken}</div>
                </div>
                <CopyButton
                  value={qrToken}
                  className="border-stone-200 bg-white text-stone-700 hover:bg-stone-50"
                  idleLabel={t.copy}
                />
              </div>
              <div className="mt-3 flex items-center justify-between text-[10px] font-black uppercase tracking-widest text-stone-400">
                <span>
                  {t.status}: {statusLabel}
                </span>
                {expiresAt ? (
                  <span>
                    {t.validUntil}:{' '}
                    {new Date(expiresAt).toLocaleString(dateLocale)}
                  </span>
                ) : (
                  <span />
                )}
              </div>
            </div>

            {savedOffline ? (
              <div className="flex items-center justify-between gap-3 rounded-2xl border border-green-100 bg-green-50 px-4 py-3">
                <span className="flex items-center gap-2 text-xs font-bold text-green-800">
                  <ShieldCheck size={16} />
                  {to.savedOnDevice}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    removeOfflineTicket(qrToken);
                    setSavedOffline(false);
                  }}
                  className="text-[10px] font-black uppercase tracking-widest text-green-800 underline"
                >
                  {to.remove}
                </button>
              </div>
            ) : null}

            {manageAvailable ? (
              <button
                type="button"
                onClick={openManage}
                disabled={manageBusy}
                className="w-full inline-flex items-center justify-center rounded-xl px-4 py-3 text-[10px] font-black uppercase tracking-widest border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-100 hover:bg-stone-50 dark:hover:bg-stone-800 transition disabled:opacity-50"
              >
                {dict.ticketingPublic.manageLink}
              </button>
            ) : null}
            {wallet.apple || wallet.google ? (
              <div className="grid gap-2 sm:grid-cols-2">
                {wallet.apple ? (
                  <a
                    href={wallet.apple}
                    className="inline-flex items-center justify-center rounded-xl px-4 py-3 text-xs font-black bg-black text-white hover:bg-stone-800 transition"
                  >
                    {dict.wallet.addApple}
                  </a>
                ) : null}
                {wallet.google ? (
                  <a
                    href={wallet.google}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center rounded-xl px-4 py-3 text-xs font-black bg-stone-800 text-white hover:bg-stone-700 transition"
                  >
                    {dict.wallet.addGoogle}
                  </a>
                ) : null}
              </div>
            ) : null}

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={downloadQr}
                disabled={!qrUrl}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-[10px] font-black uppercase tracking-widest border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 transition disabled:opacity-50"
              >
                <Download size={16} />
                {t.download}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-[10px] font-black uppercase tracking-widest border border-green-200 bg-green-600 text-white hover:bg-green-700 transition"
              >
                {t.done}
              </button>
            </div>
          </div>
    </Dialog>
  );
}
