'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Bell, CheckCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useDictionary } from '@/app/context/DictionaryContext';
import { navigateToHref } from '@/app/components/CommandPalette';

type Notification = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link_url: string | null;
  is_read: boolean;
  created_at: string;
};

const POLL_MS = 60_000;

async function call(method: 'GET' | 'PATCH', query = '', body?: unknown) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return null;
  const res = await fetch(`/api/notifications${query}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}

/** Lehký zvoneček s odznakem nepřečtených notifikací (hlavička /clen a adminu). */
export default function NotificationBell({ lang, className }: { lang: string; className?: string }) {
  const dict = useDictionary() as unknown as { notificationCenter: Record<string, any> };
  const t = dict.notificationCenter;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [items, setItems] = useState<Notification[] | null>(null);
  const [failed, setFailed] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const refreshCount = useCallback(async () => {
    try {
      const r = await call('GET', '?count=1');
      if (r) setUnread(Number(r.unread) || 0);
    } catch {}
  }, []);

  const loadList = useCallback(async () => {
    try {
      setFailed(false);
      const r = await call('GET', '?limit=30');
      if (r) {
        setItems(r.items || []);
        setUnread(Number(r.unread) || 0);
      }
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    refreshCount();
    const h = window.setInterval(() => {
      if (document.visibilityState === 'visible') refreshCount();
    }, POLL_MS);
    return () => window.clearInterval(h);
  }, [refreshCount]);

  useEffect(() => {
    if (open) loadList();
  }, [loadList, open]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const markRead = async (n: Notification) => {
    if (!n.is_read) {
      setItems((list) => (list || []).map((x) => (x.id === n.id ? { ...x, is_read: true } : x)));
      setUnread((u) => Math.max(0, u - 1));
      call('PATCH', '', { id: n.id }).catch(() => {});
    }
  };

  const markAll = async () => {
    setItems((list) => (list || []).map((x) => ({ ...x, is_read: true })));
    setUnread(0);
    call('PATCH', '', { all: true }).catch(() => {});
  };

  const fmt = (iso: string) =>
    new Date(iso).toLocaleString(lang === 'en' ? 'en-GB' : 'cs-CZ', { timeZone: 'Europe/Prague', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });

  const fixLang = (href: string) => href.replace(/^\/(cs|en)(?=\/|#|$)/, `/${lang}`);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`${t.open}${unread ? ` (${unread} ${t.unread})` : ''}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={t.title}
        className={
          className ||
          'relative flex h-10 w-10 items-center justify-center rounded-2xl border-2 border-black bg-white text-black transition hover:border-green-600 hover:bg-green-50 hover:text-green-600 dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500 dark:hover:bg-green-950 dark:hover:text-green-500'
        }
      >
        <Bell size={16} />
        {unread > 0 ? (
          <span className="absolute -right-1.5 -top-1.5 min-w-[1.25rem] h-5 px-1 rounded-full bg-red-600 text-white text-[10px] font-black leading-5 text-center ring-2 ring-white dark:ring-black">
            {unread > 99 ? '99+' : unread}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label={t.title}
          className="fixed inset-x-3 top-16 z-[10002] max-h-[80dvh] sm:absolute sm:inset-x-auto sm:right-0 sm:top-12 sm:w-96 rounded-[1.5rem] border-2 border-black bg-white shadow-xl dark:border-white dark:bg-black overflow-hidden"
        >
          <div className="flex items-center justify-between gap-2 border-b-2 border-black px-4 py-3 dark:border-white">
            <div className="text-xs font-black uppercase tracking-widest text-black dark:text-white">{t.title}</div>
            {unread > 0 ? (
              <button type="button" onClick={markAll} className="inline-flex items-center gap-1 text-[11px] font-bold text-green-700 hover:underline dark:text-green-400">
                <CheckCheck size={14} /> {t.markAll}
              </button>
            ) : null}
          </div>
          <div className="max-h-[60dvh] overflow-y-auto overscroll-contain">
            {failed ? (
              <div className="p-6 text-center text-sm font-bold text-stone-500">{t.loadFailed}</div>
            ) : items === null ? (
              <div className="p-6 text-center text-sm font-bold text-stone-400">…</div>
            ) : items.length === 0 ? (
              <div className="p-6 text-center text-sm font-bold text-stone-500">{t.empty}</div>
            ) : (
              <ul className="divide-y divide-stone-200 dark:divide-stone-800">
                {items.map((n) => (
                  <li key={n.id}>
                    <button
                      type="button"
                      onClick={() => {
                        markRead(n);
                        if (n.link_url) {
                          setOpen(false);
                          navigateToHref(router, fixLang(n.link_url));
                        }
                      }}
                      className={`w-full text-left px-4 py-3 transition hover:bg-green-50 dark:hover:bg-green-950/40 ${n.is_read ? '' : 'bg-amber-50/60 dark:bg-amber-950/20'}`}
                    >
                      <div className="flex items-start gap-2">
                        {!n.is_read ? <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-red-600" aria-hidden /> : <span className="mt-1.5 h-2 w-2 shrink-0" />}
                        <div className="min-w-0">
                          <div className="text-[10px] font-black uppercase tracking-widest text-stone-400">
                            {t.types?.[n.type] || n.type} · {fmt(n.created_at)}
                          </div>
                          <div className="font-bold text-sm text-black dark:text-white">{n.title}</div>
                          {n.body ? <div className="text-xs text-stone-600 dark:text-stone-400 mt-0.5">{n.body}</div> : null}
                        </div>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
