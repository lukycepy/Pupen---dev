'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Notice from '@/app/components/ui/Notice';
import { inputClass, labelClass, primaryButtonClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { authFetch } from '@/lib/auth-fetch';
import type { InvItem, Loan } from '@/lib/inventory';

type Detector = { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
const tokenOf = (raw: string) => raw.match(/[a-f0-9]{32}/i)?.[0].toLowerCase() ?? '';

/** Čtečka štítků (INV-007): vydání, vrácení a inventura. Dekóduje se jen v prohlížeči (CUST-005). */
export default function Scanner({ initial }: { initial: string }) {
  const t = useDictionary().admin.inventory;
  const lang = useLang();
  const client = useQueryClient();
  const [token, setToken] = useState(tokenOf(initial));
  const [camera, setCamera] = useState(false);
  const [failed, setFailed] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const data = useQuery({ queryKey: ['admin', 'inventory'], queryFn: () => authFetch<{ items: InvItem[]; loans: Loan[] }>('/api/admin/inventory') });
  const act = useMutation({
    mutationFn: ({ url, method, body }: { url: string; method: string; body: unknown }) => authFetch(url, { method, body: JSON.stringify(body) }),
    onSuccess: () => void client.invalidateQueries({ queryKey: ['admin', 'inventory'] }),
    onError: () => setFailed(true),
  });

  useEffect(() => {
    if (!camera) return;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | undefined;
    let cancelled = false;
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
        if (cancelled || !video.current) return stream.getTracks().forEach((track) => track.stop());
        video.current.srcObject = stream;
        await video.current.play();
        const Native = (globalThis as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
        const detector = Native ? new Native({ formats: ['qr_code'] }) : null;
        const jsqr = detector ? null : (await import('jsqr')).default;
        timer = setInterval(async () => {
          const v = video.current;
          if (!v || v.readyState < 2) return;
          let raw = '';
          if (detector) raw = (await detector.detect(v).catch(() => []))[0]?.rawValue ?? '';
          else if (jsqr && canvas.current) {
            canvas.current.width = v.videoWidth;
            canvas.current.height = v.videoHeight;
            const ctx = canvas.current.getContext('2d', { willReadFrequently: true });
            if (!ctx) return;
            ctx.drawImage(v, 0, 0);
            const image = ctx.getImageData(0, 0, canvas.current.width, canvas.current.height);
            raw = jsqr(image.data, image.width, image.height)?.data ?? '';
          }
          const found = tokenOf(raw);
          if (found) setToken(found);
        }, 400);
      } catch {
        setFailed(true);
        setCamera(false);
      }
    })();
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [camera]);

  const item = data.data?.items.find((i) => i.qr_token === token);
  const loans = data.data?.loans.filter((l) => ['approved', 'issued'].includes(l.status) && l.items.some((i) => i.item_id === item?.id)) ?? [];

  return (
    <div className="workspace mx-auto max-w-xl space-y-4 p-4 text-black dark:text-white">
      <h1 className="text-2xl font-extrabold">{t.scannerTitle}</h1>
      <Link href={`/${lang}/admin?tab=inventory`} className={smallButtonClass}>
        {t.back}
      </Link>
      {failed ? <Notice tone="error">{t.scanError}</Notice> : null}
      <button type="button" className={primaryButtonClass} onClick={() => setCamera((c) => !c)}>
        {camera ? t.cameraOff : t.cameraOn}
      </button>
      <video ref={video} playsInline muted className={camera ? 'w-full rounded-2xl border-2 border-black dark:border-white' : 'hidden'} />
      <canvas ref={canvas} className="hidden" />
      <label className={labelClass}>
        {t.manualToken}
        <input defaultValue={token} onChange={(e) => setToken(tokenOf(e.target.value))} className={inputClass} />
      </label>
      {token && data.data && !item ? <Notice tone="error">{t.unknownToken}</Notice> : null}
      {item ? (
        <div className="space-y-3 rounded-2xl border-2 border-black p-4 dark:border-white">
          <p className="text-lg font-extrabold">{item.name}</p>
          <p className="text-sm font-bold">
            {item.room} {item.location} · {t.statuses[item.status]} · {item.quantity}×
          </p>
          <p className="text-xs font-medium">{item.last_audit_at ? `${t.lastAudit}: ${new Date(item.last_audit_at).toLocaleString(lang === 'en' ? 'en-GB' : 'cs-CZ', { timeZone: 'Europe/Prague' })}` : t.neverAudited}</p>
          <button type="button" className={smallButtonClass} disabled={act.isPending} onClick={() => act.mutate({ url: '/api/admin/inventory', method: 'POST', body: { action: 'audit', id: item.id } })}>
            {t.markAudited}
          </button>
          {loans.map((loan) => (
            <div key={loan.id} className="flex flex-wrap items-center justify-between gap-2 border-t-2 border-black pt-3 text-sm font-bold dark:border-white">
              {loan.borrower_name} · {t.loanStatuses[loan.status]}
              <button type="button" className={smallButtonClass} disabled={act.isPending} onClick={() => act.mutate({ url: `/api/admin/inventory/loans/${loan.id}`, method: 'PATCH', body: { action: loan.status === 'issued' ? 'return' : 'issue' } })}>
                {loan.status === 'issued' ? t.actions.return : t.actions.issue}
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
