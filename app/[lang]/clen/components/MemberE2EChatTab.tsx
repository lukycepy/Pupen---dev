'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Download, KeyRound, Loader2, Lock, Radio, Search, Send, ShieldCheck, Upload } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authJson } from '@/lib/http/auth-fetch';
import { supabase } from '@/lib/supabase';
import {
  decryptMessage,
  deriveConversationKey,
  encryptMessage,
  exportBackup,
  generateIdentity,
  importBackup,
  loadIdentity,
  parseBackup,
  saveIdentity,
  type Identity,
  type KeyBackup,
} from '@/lib/e2e/crypto';
import { formatFingerprint, sanitizePublicJwk, type PublicJwk } from '@/lib/e2e/shared';

type Contact = { id: string; name: string; fingerprint: string | null; lastMessageAt: string | null };
type RawMessage = { id: string; sender_id: string; recipient_id: string; ciphertext: string; iv: string; sender_key_fingerprint: string; created_at: string };
type ShownMessage = { id: string; mine: boolean; text: string | null; at: string };
type KeyState = 'loading' | 'unsupported' | 'ready' | 'restore' | 'mismatch';
type ServerKey = { user_id: string; public_key_jwk: unknown; fingerprint: string };

const SEEN_KEY = 'pupen-e2e-seen-fingerprints';

function seenFingerprints(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY) || '{}') || {};
  } catch {
    return {};
  }
}

export default function MemberE2EChatTab({ userId, lang }: { userId: string; lang: string }) {
  const t = useDictionary().e2eChat;
  const { showToast } = useToast();
  const [keyState, setKeyState] = useState<KeyState>('loading');
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [serverFp, setServerFp] = useState<string | null>(null);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [filter, setFilter] = useState('');
  const [peer, setPeer] = useState<Contact | null>(null);
  const [peerJwk, setPeerJwk] = useState<{ jwk: PublicJwk; fingerprint: string } | null>(null);
  const [messages, setMessages] = useState<ShownMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [password, setPassword] = useState('');
  const [live, setLive] = useState(false);
  const [unread, setUnread] = useState<Record<string, number>>({});
  const [keyChanged, setKeyChanged] = useState(false);
  const convKey = useRef<CryptoKey | null>(null);
  const lastAt = useRef<string | null>(null);
  const seenIds = useRef<Set<string>>(new Set());
  const listRef = useRef<HTMLDivElement | null>(null);

  // 1) Identita: lokální privátní klíč (IndexedDB) ↔ veřejný klíč na serveru.
  const publish = useCallback(async (id: Identity) => {
    await authJson('/api/member/e2e/keys', { method: 'PUT', json: { publicJwk: id.publicJwk, fingerprint: id.fingerprint } });
    setServerFp(id.fingerprint);
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      if (typeof window === 'undefined' || !window.crypto?.subtle || !('indexedDB' in window)) {
        setKeyState('unsupported');
        return;
      }
      try {
        const [local, server] = await Promise.all([
          loadIdentity(userId).catch(() => null),
          authJson<{ keys: ServerKey[] }>('/api/member/e2e/keys'),
        ]);
        if (!alive) return;
        const remote = server.keys?.[0]?.fingerprint || null;
        setServerFp(remote);
        if (local) {
          setIdentity(local);
          if (!remote) {
            await publish(local);
            setKeyState('ready');
          } else setKeyState(remote === local.fingerprint ? 'ready' : 'mismatch');
        } else if (remote) {
          setKeyState('restore');
        } else {
          const id = await generateIdentity();
          await saveIdentity(userId, id);
          await publish(id);
          if (!alive) return;
          setIdentity(id);
          setKeyState('ready');
        }
      } catch {
        if (alive) setKeyState('unsupported');
      }
    })();
    return () => {
      alive = false;
    };
  }, [userId, publish]);

  // 2) Kontakty (aktivní členové).
  const loadContacts = useCallback(async () => {
    try {
      const r = await authJson<{ contacts: Contact[] }>('/api/member/e2e/contacts');
      setContacts(r.contacts || []);
    } catch {}
  }, []);
  useEffect(() => {
    if (keyState !== 'ready') return;
    void loadContacts();
    const iv = setInterval(() => void loadContacts(), 60_000);
    return () => clearInterval(iv);
  }, [keyState, loadContacts]);

  // 3) Konverzace: odvození klíče z ECDH a dešifrování.
  const decryptBatch = useCallback(
    async (rows: RawMessage[], key: CryptoKey, peerFp: string) => {
      const out: ShownMessage[] = [];
      for (const m of rows) {
        if (seenIds.current.has(m.id)) continue;
        seenIds.current.add(m.id);
        const mine = m.sender_id === userId;
        // Zprávu šifrovanou starším klíčem odesílatele současným klíčem neotevřeme.
        const keyOk = mine ? m.sender_key_fingerprint === identity?.fingerprint : m.sender_key_fingerprint === peerFp;
        let text: string | null = null;
        if (keyOk) text = await decryptMessage(key, m.ciphertext, m.iv).catch(() => null);
        out.push({ id: m.id, mine, text, at: m.created_at });
        if (!lastAt.current || m.created_at > lastAt.current) lastAt.current = m.created_at;
      }
      return out;
    },
    [identity?.fingerprint, userId],
  );

  const fetchNew = useCallback(async () => {
    if (!peer || !convKey.current || !peerJwk) return;
    const q = lastAt.current ? `&after=${encodeURIComponent(lastAt.current)}` : '';
    try {
      const r = await authJson<{ messages: RawMessage[] }>(`/api/member/e2e/messages?with=${peer.id}${q}`);
      const add = await decryptBatch(r.messages || [], convKey.current, peerJwk.fingerprint);
      if (add.length) setMessages((prev) => [...prev, ...add]);
    } catch {}
  }, [peer, peerJwk, decryptBatch]);

  const openPeer = useCallback(
    async (c: Contact) => {
      if (!identity) return;
      setPeer(c);
      setMessages([]);
      setPeerJwk(null);
      setKeyChanged(false);
      convKey.current = null;
      lastAt.current = null;
      seenIds.current = new Set();
      setUnread((u) => ({ ...u, [c.id]: 0 }));
      if (!c.fingerprint) return;
      try {
        const r = await authJson<{ keys: ServerKey[] }>(`/api/member/e2e/keys?ids=${c.id}`);
        const k = r.keys?.[0];
        const jwk = sanitizePublicJwk(k?.public_key_jwk);
        if (!k || !jwk) return;
        const seen = seenFingerprints();
        if (seen[c.id] && seen[c.id] !== k.fingerprint) setKeyChanged(true);
        localStorage.setItem(SEEN_KEY, JSON.stringify({ ...seen, [c.id]: k.fingerprint }));
        convKey.current = await deriveConversationKey(identity, userId, jwk, c.id);
        setPeerJwk({ jwk, fingerprint: k.fingerprint });
      } catch {
        showToast(t.error, 'error');
      }
    },
    [identity, userId, showToast, t.error],
  );

  useEffect(() => {
    if (peerJwk) void fetchNew();
  }, [peerJwk, fetchNew]);

  // 4) Živá aktualizace: Supabase Realtime (RLS – jen vlastní zprávy) + polling jako pojistka.
  const peerRef = useRef<Contact | null>(null);
  peerRef.current = peer;
  const fetchRef = useRef(fetchNew);
  fetchRef.current = fetchNew;
  useEffect(() => {
    if (keyState !== 'ready') return;
    const channel = supabase
      .channel(`e2e-chat-${userId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'e2e_chat_messages', filter: `recipient_id=eq.${userId}` }, (payload) => {
        const sender = String((payload.new as { sender_id?: string })?.sender_id || '');
        if (peerRef.current?.id === sender) void fetchRef.current();
        else if (sender) setUnread((u) => ({ ...u, [sender]: (u[sender] || 0) + 1 }));
      })
      .subscribe((status) => setLive(status === 'SUBSCRIBED'));
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [keyState, userId]);
  useEffect(() => {
    if (!peerJwk) return;
    const iv = setInterval(() => void fetchRef.current(), live ? 30_000 : 6_000);
    return () => clearInterval(iv);
  }, [peerJwk, live]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages.length]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || !peer || !convKey.current || !identity) return;
    setBusy(true);
    try {
      const { ciphertext, iv } = await encryptMessage(convKey.current, text.slice(0, 4000));
      await authJson('/api/member/e2e/messages', {
        method: 'POST',
        json: { recipientId: peer.id, ciphertext, iv, senderKeyFingerprint: identity.fingerprint },
      });
      setDraft('');
      await fetchNew();
    } catch {
      showToast(t.error, 'error');
    } finally {
      setBusy(false);
    }
  };

  // 5) Záloha a přenos privátního klíče.
  const adoptIdentity = async (id: Identity) => {
    await saveIdentity(userId, id);
    setIdentity(id);
    if (serverFp !== id.fingerprint) await publish(id);
    setKeyState('ready');
  };

  const restore = async (backup: KeyBackup | null) => {
    if (!backup) return showToast(t.noBackup, 'error');
    setBusy(true);
    try {
      await adoptIdentity(await importBackup(backup, password));
      setPassword('');
      showToast(t.restored, 'success');
    } catch (err) {
      showToast(err instanceof Error && err.message === 'E2E_BAD_PASSWORD' ? t.badPassword : t.error, 'error');
    } finally {
      setBusy(false);
    }
  };

  const restoreFromServer = async () => {
    try {
      const r = await authJson<{ backup: unknown }>('/api/member/e2e/backup');
      await restore(parseBackup(r.backup));
    } catch {
      showToast(t.error, 'error');
    }
  };

  const restoreFromFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      await restore(parseBackup(JSON.parse(await file.text())));
    } catch {
      showToast(t.noBackup, 'error');
    }
  };

  const createBackup = async (mode: 'server' | 'file') => {
    if (!identity) return;
    if (password.length < 10) return showToast(t.backupWeak, 'error');
    setBusy(true);
    try {
      const b = await exportBackup(identity, password);
      if (mode === 'server') {
        await authJson('/api/member/e2e/backup', { method: 'PUT', json: b });
        showToast(t.backupSaved, 'success');
      } else {
        const url = URL.createObjectURL(new Blob([JSON.stringify(b, null, 2)], { type: 'application/json' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = 'pupen-chat-klic.json';
        a.click();
        URL.revokeObjectURL(url);
      }
      setPassword('');
    } catch {
      showToast(t.error, 'error');
    } finally {
      setBusy(false);
    }
  };

  const newKey = async () => {
    if (!window.confirm(t.newKeyWarning)) return;
    setBusy(true);
    try {
      await adoptIdentity(await generateIdentity());
    } catch {
      showToast(t.error, 'error');
    } finally {
      setBusy(false);
    }
  };

  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return f ? contacts.filter((c) => c.name.toLowerCase().includes(f)) : contacts;
  }, [contacts, filter]);

  const card = 'rounded-[2rem] border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 p-6';
  const input = 'w-full rounded-2xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 px-4 py-3 text-sm font-medium placeholder:text-stone-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500';
  const btn = 'inline-flex items-center justify-center gap-2 rounded-2xl px-4 py-3 text-xs font-black transition disabled:opacity-50';
  const dt = (v: string) => new Date(v).toLocaleString(lang === 'en' ? 'en-GB' : 'cs-CZ', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });

  const passwordField = (
    <label className="block text-xs font-bold text-stone-700 dark:text-stone-200">
      {t.password}
      <input type="password" autoComplete="new-password" className={`${input} mt-1`} value={password} onChange={(e) => setPassword(e.target.value)} />
    </label>
  );

  return (
    <div className="space-y-6">
      <div className={card}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-2xl font-black text-stone-900 dark:text-white flex items-center gap-2"><Lock className="text-green-600" /> {t.title}</h2>
            <p className="mt-1 text-sm text-stone-600 dark:text-stone-300">{t.subtitle}</p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-green-50 dark:bg-green-950 text-green-800 dark:text-green-300 px-3 py-1 text-[10px] font-black uppercase tracking-widest">
            <ShieldCheck size={14} /> {t.e2eBadge}
          </span>
        </div>
        {keyState === 'ready' && identity ? (
          <p className="mt-4 text-xs text-stone-500 dark:text-stone-400">
            {t.yourFingerprint}: <code className="font-mono text-stone-800 dark:text-stone-200 break-all">{formatFingerprint(identity.fingerprint)}</code>
          </p>
        ) : null}
      </div>

      {keyState === 'loading' ? (
        <div className={`${card} flex items-center gap-2 text-sm text-stone-500`}><Loader2 size={16} className="animate-spin" /> {t.loading}</div>
      ) : null}
      {keyState === 'unsupported' ? <div className={`${card} text-sm font-bold text-red-700 dark:text-red-300`}>{t.unsupported}</div> : null}

      {keyState === 'restore' || keyState === 'mismatch' ? (
        <div className={`${card} space-y-4`}>
          <h3 className="font-black text-stone-900 dark:text-white flex items-center gap-2"><KeyRound size={18} /> {keyState === 'restore' ? t.restoreTitle : t.mismatchTitle}</h3>
          <p className="text-sm text-stone-600 dark:text-stone-300">{keyState === 'restore' ? t.restoreHint : t.mismatchHint}</p>
          {passwordField}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy || !password} onClick={() => void restoreFromServer()} className={`${btn} bg-green-700 text-white`}>{t.restoreServer}</button>
            <label className={`${btn} border border-stone-300 dark:border-stone-600 text-stone-800 dark:text-stone-100 cursor-pointer ${!password ? 'opacity-50 pointer-events-none' : ''}`}>
              <Upload size={14} /> {t.restoreFile}
              <input type="file" accept="application/json,.json" className="sr-only" onChange={(e) => void restoreFromFile(e.target.files?.[0])} />
            </label>
            {keyState === 'mismatch' && identity ? (
              <button type="button" disabled={busy} onClick={() => void adoptIdentity(identity)} className={`${btn} border border-stone-300 dark:border-stone-600 text-stone-800 dark:text-stone-100`}>{t.useThisDevice}</button>
            ) : null}
            <button type="button" disabled={busy} onClick={() => void newKey()} className={`${btn} border border-red-300 dark:border-red-700 text-red-700 dark:text-red-300`}>{t.newKey}</button>
          </div>
        </div>
      ) : null}

      {keyState === 'ready' ? (
        <>
          <div className="grid gap-6 lg:grid-cols-12">
            <aside className={`${card} lg:col-span-4 space-y-3`}>
              <div className="flex items-center justify-between">
                <h3 className="font-black text-stone-900 dark:text-white">{t.contactsTitle}</h3>
                <span title={live ? t.live : t.polling} className={`inline-flex items-center gap-1 text-[10px] font-black uppercase ${live ? 'text-green-700 dark:text-green-400' : 'text-stone-400'}`}>
                  <Radio size={12} /> {live ? t.live : t.polling}
                </span>
              </div>
              <label className="relative block">
                <span className="sr-only">{t.searchContacts}</span>
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
                <input className={`${input} pl-9 py-2`} placeholder={t.searchContacts} value={filter} onChange={(e) => setFilter(e.target.value)} />
              </label>
              <ul className="max-h-[420px] overflow-y-auto divide-y divide-stone-100 dark:divide-stone-800">
                {shown.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => void openPeer(c)}
                      className={`w-full text-left py-2.5 px-2 rounded-xl flex items-center justify-between gap-2 transition ${peer?.id === c.id ? 'bg-green-50 dark:bg-green-950' : 'hover:bg-stone-50 dark:hover:bg-stone-800'}`}
                    >
                      <span className="min-w-0">
                        <span className={`block truncate font-bold ${c.fingerprint ? 'text-stone-900 dark:text-white' : 'text-stone-400'}`}>{c.name}</span>
                        <span className="block text-[11px] text-stone-500 dark:text-stone-400">{c.fingerprint ? (c.lastMessageAt ? dt(c.lastMessageAt) : t.noMessagesYet) : t.noKey}</span>
                      </span>
                      {unread[c.id] ? <span className="rounded-full bg-green-600 text-white px-2 py-0.5 text-[10px] font-black">{unread[c.id]}</span> : null}
                    </button>
                  </li>
                ))}
                {!shown.length ? <li className="py-4 text-sm text-stone-500 dark:text-stone-400">{t.noContacts}</li> : null}
              </ul>
            </aside>

            <section className={`${card} lg:col-span-8 flex flex-col min-h-[460px]`}>
              {!peer ? (
                <p className="m-auto text-sm text-stone-500 dark:text-stone-400">{t.selectContact}</p>
              ) : !peer.fingerprint ? (
                <p className="m-auto text-sm text-stone-500 dark:text-stone-400">{t.peerNoKey}</p>
              ) : (
                <>
                  <header className="pb-3 border-b border-stone-100 dark:border-stone-800">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-black text-stone-900 dark:text-white">{peer.name}</div>
                      <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-widest text-green-700 dark:text-green-400"><Lock size={12} /> {t.e2eBadge}</span>
                    </div>
                    {peerJwk ? (
                      <details className="mt-2 text-xs text-stone-600 dark:text-stone-300">
                        <summary className="cursor-pointer font-bold">{t.compareFingerprints}</summary>
                        <p className="mt-2">{t.verifyHint}</p>
                        <dl className="mt-2 grid gap-1 font-mono break-all">
                          <div><dt className="inline font-sans font-bold">{t.yourFingerprint}: </dt><dd className="inline">{formatFingerprint(identity?.fingerprint || '')}</dd></div>
                          <div><dt className="inline font-sans font-bold">{t.peerFingerprint}: </dt><dd className="inline">{formatFingerprint(peerJwk.fingerprint)}</dd></div>
                        </dl>
                      </details>
                    ) : null}
                    {keyChanged ? (
                      <p role="alert" className="mt-2 flex items-center gap-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 p-2 text-xs font-bold text-amber-800 dark:text-amber-200"><AlertTriangle size={14} /> {t.keyChanged}</p>
                    ) : null}
                  </header>
                  <div ref={listRef} className="flex-1 overflow-y-auto py-4 space-y-2 max-h-[420px]" aria-live="polite">
                    {!messages.length ? <p className="text-center text-sm text-stone-500 dark:text-stone-400">{t.empty}</p> : null}
                    {messages.map((m) => (
                      <div key={m.id} className={`flex ${m.mine ? 'justify-end' : 'justify-start'}`}>
                        <div className={`max-w-[80%] rounded-2xl px-4 py-2 text-sm ${m.mine ? 'bg-green-700 text-white' : 'bg-stone-100 dark:bg-stone-800 text-stone-900 dark:text-stone-100'}`}>
                          {m.text !== null ? <div className="whitespace-pre-wrap break-words">{m.text}</div> : <div className="italic opacity-75">{t.undecryptable}</div>}
                          <div className="mt-1 text-[10px] opacity-70 text-right">{dt(m.at)}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                  <form onSubmit={send} className="pt-3 border-t border-stone-100 dark:border-stone-800 flex gap-2">
                    <label className="flex-1">
                      <span className="sr-only">{t.messagePlaceholder}</span>
                      <input className={input} maxLength={4000} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={t.messagePlaceholder} disabled={!peerJwk} />
                    </label>
                    <button type="submit" disabled={busy || !draft.trim() || !peerJwk} className={`${btn} bg-green-700 text-white`} aria-label={t.send}>
                      {busy ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
                    </button>
                  </form>
                </>
              )}
            </section>
          </div>

          <div className={`${card} space-y-3`}>
            <h3 className="font-black text-stone-900 dark:text-white flex items-center gap-2"><KeyRound size={18} /> {t.backupTitle}</h3>
            <p className="text-sm text-stone-600 dark:text-stone-300">{t.backupHint}</p>
            <div className="max-w-md">{passwordField}</div>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy || password.length < 10} onClick={() => void createBackup('server')} className={`${btn} bg-green-700 text-white`}>{t.backupSave}</button>
              <button type="button" disabled={busy || password.length < 10} onClick={() => void createBackup('file')} className={`${btn} border border-stone-300 dark:border-stone-600 text-stone-800 dark:text-stone-100`}>
                <Download size={14} /> {t.backupDownload}
              </button>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
