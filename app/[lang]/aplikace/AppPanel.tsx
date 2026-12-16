'use client';

/* eslint-disable @next/next/no-img-element -- uložené QR kódy jako data URI */
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { smallButtonClass } from '@/app/components/ui/formStyles';
import { useAuth } from '@/app/context/AuthContext';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { authFetch } from '@/lib/auth-fetch';
import { readOffline, type OfflineItem } from '@/lib/offline-store';

function keyBytes(base64url: string) {
  const raw = atob(base64url.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export default function AppPanel() {
  const t = useDictionary().analyticsPage.app;
  const lang = useLang();
  const { user } = useAuth();
  const [items, setItems] = useState<OfflineItem[]>([]);
  const [key, setKey] = useState<string | null>(null);
  const [push, setPush] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    const load = async () => {
      setItems(readOffline());
      const res = await fetch('/api/push').catch(() => null);
      if (!res?.ok || !('serviceWorker' in navigator) || !('PushManager' in window)) return;
      setKey(((await res.json()) as { key: string | null }).key);
      const reg = await navigator.serviceWorker.getRegistration();
      setPush(!!(await reg?.pushManager.getSubscription()));
    };
    void load();
  }, []);

  const toggle = async () => {
    setError(false);
    try {
      const reg = await navigator.serviceWorker.ready;
      const current = await reg.pushManager.getSubscription();
      if (current) {
        await authFetch('/api/push', { method: 'POST', body: JSON.stringify({ endpoint: current.endpoint, active: false }) });
        await current.unsubscribe();
        setPush(false);
      } else {
        const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key!) });
        await authFetch('/api/push', { method: 'POST', body: JSON.stringify({ endpoint: sub.endpoint, active: true }) });
        setPush(true);
      }
    } catch {
      setError(true);
    }
  };

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <h2 className="text-xl font-extrabold">{t.saved}</h2>
        {items.length ? null : <p className="text-sm font-medium">{t.nothing}</p>}
        {items.map((i) => (
          <details key={i.url} className="rounded-2xl border-2 border-black p-4 dark:border-white">
            <summary className="cursor-pointer font-bold">{i.title}</summary>
            <img src={i.image} alt={i.title} className="mx-auto mt-3 w-full max-w-xs rounded-xl bg-white p-2" />
          </details>
        ))}
      </section>
      {key && user ? (
        <section className="space-y-2">
          <h2 className="text-xl font-extrabold">{t.push}</h2>
          <button type="button" aria-pressed={push} className={smallButtonClass} onClick={() => void toggle()}>{push ? t.pushOff : t.pushOn}</button>
          {error ? <p className="text-sm font-bold text-red-600 dark:text-red-400">{t.pushError}</p> : null}
        </section>
      ) : null}
      <Link href={`/${lang}/novinky-webu`} className="block text-sm font-bold underline">{t.changelog}</Link>
    </div>
  );
}
