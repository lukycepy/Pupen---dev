'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { BellRing } from 'lucide-react';
import { authJson } from '@/lib/http/auth-fetch';
import { useDictionary } from '@/app/context/DictionaryContext';

type State = 'loading' | 'unsupported' | 'disabled' | 'denied' | 'off' | 'on';

function urlBase64ToUint8Array(base64: string) {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

/** Přihlášení k Web Push notifikacím v tomto zařízení (vyžaduje VAPID na serveru). */
export default function PushNotificationsToggle() {
  const t = useDictionary().webPush;
  const [state, setState] = useState<State>('loading');
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
      setState('unsupported');
      return;
    }
    try {
      const cfg = await fetch('/api/push/subscribe', { cache: 'no-store' }).then((r) => r.json());
      if (!cfg?.enabled || !cfg.publicKey) {
        setState('disabled');
        return;
      }
      setPublicKey(String(cfg.publicKey));
      if (Notification.permission === 'denied') {
        setState('denied');
        return;
      }
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      setState(sub ? 'on' : 'off');
    } catch {
      setState('disabled');
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const enable = async () => {
    if (!publicKey) return;
    setBusy(true);
    setError('');
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        setState(perm === 'denied' ? 'denied' : 'off');
        return;
      }
      const reg = (await navigator.serviceWorker.getRegistration()) || (await navigator.serviceWorker.register('/sw.js'));
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) }));
      await authJson('/api/push/subscribe', { method: 'POST', json: { subscription: sub.toJSON() } });
      setState('on');
    } catch {
      setError(t.error);
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    setBusy(true);
    setError('');
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      if (sub) {
        await authJson('/api/push/subscribe', { method: 'DELETE', json: { endpoint: sub.endpoint } }).catch(() => {});
        await sub.unsubscribe();
      }
      setState('off');
    } catch {
      setError(t.error);
    } finally {
      setBusy(false);
    }
  };

  const hint =
    state === 'unsupported' ? t.unsupported : state === 'disabled' ? t.notConfigured : state === 'denied' ? t.denied : state === 'on' ? t.enabledHint : t.description;

  return (
    <div className="bg-white dark:bg-stone-900 p-6 rounded-[2rem] border border-stone-100 dark:border-stone-800 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
      <div className="flex items-start gap-3">
        <BellRing className="text-green-600 shrink-0 mt-1" size={20} />
        <div>
          <div className="font-black text-stone-900 dark:text-white">{t.title}</div>
          <p className="text-sm font-medium text-stone-500">{hint}</p>
          {error ? <p role="alert" className="text-sm font-bold text-red-600 mt-1">{error}</p> : null}
        </div>
      </div>
      {state === 'off' || state === 'on' ? (
        <button
          type="button"
          disabled={busy}
          onClick={state === 'on' ? disable : enable}
          className={`inline-flex items-center justify-center rounded-xl px-4 py-2.5 text-[10px] font-black uppercase tracking-widest transition disabled:opacity-50 ${state === 'on' ? 'border border-stone-200 bg-white text-stone-700 hover:bg-stone-50' : 'bg-green-600 text-white hover:bg-green-700'}`}
        >
          {state === 'on' ? t.disable : t.enable}
        </button>
      ) : null}
    </div>
  );
}
