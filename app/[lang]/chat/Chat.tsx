'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Notice from '@/app/components/ui/Notice';
import { inputClass, labelClass, primaryButtonClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { authFetch } from '@/lib/auth-fetch';
import * as crypt from '@/lib/chat-crypto';
import { keyChanged, loadIdentity, saveIdentity, trustKey, type Identity } from '@/lib/chat-store';
import { fmt } from '@/lib/format';

type Person = { id: string; name: string; publicKey: string };
type Room = { id: string; nameIv: string; nameCipher: string; wrapped: string; wrapIv: string; wrapperKey: string; forKey: string; members: { id: string; forKey: string }[] };
type State = { me: string; publicKey: string | null; people: Person[]; rooms: Room[] };
type Opened = Room & { name: string; key: CryptoKey | null; raw: Uint8Array | null };

const card = 'space-y-2 rounded-2xl border-2 border-black p-4 dark:border-white';
const post = (body: unknown) => authFetch('/api/chat', { method: 'POST', body: JSON.stringify(body) });

export default function Chat() {
  const t = useDictionary().chatPage;
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['chat'], queryFn: () => authFetch<State>('/api/chat'), refetchInterval: 15_000, retry: false });
  const [identity, setIdentity] = useState<Identity | null | undefined>(undefined);
  const me = query.data?.me;
  useEffect(() => {
    if (!me) return;
    let alive = true;
    loadIdentity(me).then((found) => alive && setIdentity(found ?? null)).catch(() => alive && setIdentity(null));
    return () => {
      alive = false;
    };
  }, [me]);
  if (query.isError) return <div className="mx-auto max-w-xl px-4 py-10"><Notice tone="error">{t.denied}</Notice></div>;
  if (!query.data || identity === undefined) return null;
  const d = query.data;
  const ready = identity && identity.publicKey === d.publicKey;
  return (
    <div className="workspace mx-auto max-w-3xl space-y-4 px-4 py-10 text-black dark:text-white">
      <h1 className="border-b-2 border-black pb-5 text-3xl font-extrabold tracking-tight dark:border-white">{t.title}</h1>
      <Notice tone="info">{t.intro}</Notice>
      {ready ? (
        <Rooms state={d} identity={identity} />
      ) : (
        <Setup me={d.me} registered={d.publicKey} local={identity} onReady={(value) => { setIdentity(value); void client.invalidateQueries({ queryKey: ['chat'] }); }} />
      )}
    </div>
  );
}

function Setup({ me, registered, local, onReady }: { me: string; registered: string | null; local: Identity | null; onReady: (identity: Identity) => void }) {
  const t = useDictionary().chatPage;
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const adopt = async (jwk: JsonWebKey) => {
    const identity = { publicKey: crypt.publicFromJwk(jwk), key: await crypt.importPrivate(jwk) };
    await saveIdentity(me, identity);
    await post({ action: 'key', public_key: identity.publicKey });
    onReady(identity);
  };
  const create = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const passphrase = String(new FormData(e.currentTarget).get('passphrase'));
    if (registered && !window.confirm(t.replaceConfirm)) return;
    setBusy(true);
    try {
      const { privateJwk } = await crypt.generateIdentity();
      const url = URL.createObjectURL(new Blob([await crypt.exportBackup(privateJwk, passphrase)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'pupen-chat-klic.json';
      link.click();
      URL.revokeObjectURL(url);
      await adopt(privateJwk);
    } catch {
      setError(t.error);
    } finally {
      setBusy(false);
    }
  };
  const restore = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      await adopt(await crypt.importBackup(await (form.get('file') as File).text(), String(form.get('passphrase'))));
    } catch {
      setError(t.badBackup);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {local && !registered ? <button type="button" className={primaryButtonClass} onClick={() => void post({ action: 'key', public_key: local.publicKey }).then(() => onReady(local))}>{t.useLocal}</button> : null}
      {registered ? <Notice tone="info">{t.otherDevice}</Notice> : null}
      <form onSubmit={restore} className={card}>
        <h2 className="text-xl font-extrabold">{t.restore}</h2>
        <label className={labelClass}>{t.backupFile}<input type="file" name="file" accept="application/json" required className="block text-sm" /></label>
        <label className={labelClass}>{t.passphrase}<input type="password" name="passphrase" required autoComplete="current-password" className={inputClass} /></label>
        <button type="submit" className={smallButtonClass} disabled={busy}>{t.restore}</button>
      </form>
      <form onSubmit={create} className={card}>
        <h2 className="text-xl font-extrabold">{t.create}</h2>
        <p className="text-sm">{t.createHint}</p>
        <label className={labelClass}>{t.passphrase}<input type="password" name="passphrase" required minLength={12} autoComplete="new-password" className={inputClass} /></label>
        <button type="submit" className={primaryButtonClass} disabled={busy}>{t.create}</button>
      </form>
      {error ? <Notice tone="error">{error}</Notice> : null}
    </>
  );
}

function Rooms({ state, identity }: { state: State; identity: Identity }) {
  const t = useDictionary().chatPage;
  const client = useQueryClient();
  const [rooms, setRooms] = useState<Opened[]>([]);
  const [active, setActive] = useState('');
  const [error, setError] = useState(false);
  const refresh = useCallback(() => client.invalidateQueries({ queryKey: ['chat'] }), [client]);
  const others = state.people.filter((p) => p.id !== state.me);

  useEffect(() => {
    let alive = true;
    void Promise.all(
      state.rooms.map(async (room): Promise<Opened> => {
        try {
          const raw = await crypt.unwrapRoomKey(identity.key, room.wrapperKey, room.wrapped, room.wrapIv, room.id);
          const key = await crypt.importRoomKey(raw);
          return { ...room, raw, key, name: await crypt.open(key, room.nameIv, room.nameCipher, `name:${room.id}`) };
        } catch {
          return { ...room, raw: null, key: null, name: t.locked };
        }
      }),
    ).then((list) => alive && setRooms(list));
    return () => {
      alive = false;
    };
  }, [state.rooms, identity, t.locked]);

  const create = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    const chosen = others.filter((p) => data.getAll('member').includes(p.id));
    const self = state.people.find((p) => p.id === state.me);
    if (!chosen.length || !self) return;
    setError(false);
    try {
      const id = crypto.randomUUID();
      const raw = crypt.newRoomKey();
      const name = await crypt.seal(await crypt.importRoomKey(raw), String(data.get('name')), `name:${id}`);
      const members = await Promise.all([self, ...chosen].map(async (p) => ({ user_id: p.id, ...(await crypt.wrapRoomKey(identity.key, p.publicKey, raw, id)) })));
      await post({ action: 'create', id, name_iv: name.iv, name_cipher: name.cipher, members });
      form.reset();
      setActive(id);
      void refresh();
    } catch {
      setError(true);
    }
  };

  const room = rooms.find((r) => r.id === active);
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {rooms.map((r) => <button key={r.id} type="button" aria-pressed={r.id === active} className={`${smallButtonClass} ${r.id === active ? 'ring-2 ring-green-500' : ''}`} onClick={() => setActive(r.id)}>{r.name}</button>)}
      </div>
      {room ? <Conversation key={room.id} room={room} state={state} identity={identity} onChange={refresh} /> : null}
      <details className={card}>
        <summary className="cursor-pointer font-extrabold">{t.newRoom}</summary>
        <form onSubmit={create} className="space-y-2">
          <label className={labelClass}>{t.roomName}<input name="name" required maxLength={80} className={inputClass} /></label>
          <fieldset className="text-sm font-medium">
            <legend className="font-bold">{t.members}</legend>
            {others.map((p) => <label key={p.id} className="mr-3 inline-flex gap-1"><input type="checkbox" name="member" value={p.id} />{p.name}</label>)}
            {others.length ? null : <p>{t.nobody}</p>}
          </fieldset>
          {error ? <Notice tone="error">{t.error}</Notice> : null}
          <button type="submit" className={smallButtonClass} disabled={!others.length}>{t.newRoom}</button>
        </form>
      </details>
    </>
  );
}

type Message = { id: number; sender_id: string; text: string; at: string };

function Conversation({ room, state, identity, onChange }: { room: Opened; state: State; identity: Identity; onChange: () => void }) {
  const t = useDictionary().chatPage;
  const lang = useLang();
  const [error, setError] = useState(false);
  const [prints, setPrints] = useState<Record<string, string>>({});
  const [trusted, setTrusted] = useState(0);
  const query = useQuery({
    queryKey: ['chat', room.id, !!room.key],
    enabled: !!room.key,
    refetchInterval: 4000,
    queryFn: async () => {
      const { messages } = await authFetch<{ messages: { id: number; sender_id: string; iv: string; cipher: string; created_at: string }[] }>(`/api/chat?room=${room.id}`);
      return Promise.all(messages.map(async (m): Promise<Message> => ({ id: m.id, sender_id: m.sender_id, at: m.created_at, text: await crypt.open(room.key!, m.iv, m.cipher, `msg:${room.id}:${m.sender_id}`).catch(() => t.unreadable) })));
    },
  });
  const members = state.people.filter((p) => room.members.some((m) => m.id === p.id));
  const memberKeys = members.map((p) => p.publicKey).join();
  useEffect(() => {
    let alive = true;
    void Promise.all(members.map(async (p) => [p.id, await crypt.fingerprint(p.publicKey)] as const)).then((list) => alive && setPrints(Object.fromEntries(list)));
    return () => {
      alive = false;
    };
    // Otisky se přepočítají jen při změně klíčů.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberKeys]);
  const changed = members.filter((p) => p.id !== state.me && keyChanged(p.id, p.publicKey));
  const stale = members.filter((p) => room.members.some((m) => m.id === p.id && m.forKey !== p.publicKey));
  const invitable = state.people.filter((p) => !room.members.some((m) => m.id === p.id));

  const send = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const text = String(new FormData(form).get('text') ?? '').trim();
    if (!text || !room.key) return;
    setError(false);
    try {
      await post({ action: 'send', room: room.id, ...(await crypt.seal(room.key, text, `msg:${room.id}:${state.me}`)) });
      form.reset();
      void query.refetch();
    } catch {
      setError(true);
    }
  };
  // Klíč místnosti se novému nebo obnovenému členovi předá jen po potvrzení, že jeho otisk sedí.
  const share = async (p: Person) => {
    if (!room.raw || !window.confirm(fmt(t.shareConfirm, { name: p.name, print: await crypt.fingerprint(p.publicKey) }))) return;
    trustKey(p.id, p.publicKey);
    await post({ action: 'share', room: room.id, member: { user_id: p.id, ...(await crypt.wrapRoomKey(identity.key, p.publicKey, room.raw, room.id)) } }).catch(() => setError(true));
    onChange();
  };

  return (
    <section className={card} data-trusted={trusted}>
      <h2 className="text-xl font-extrabold">{room.name}</h2>
      {!room.key ? <Notice tone="error">{t.lockedHint}</Notice> : null}
      {changed.map((p) => (
        <Notice key={p.id} tone="error">
          {fmt(t.keyChanged, { name: p.name })}{' '}
          <button type="button" className="font-bold underline" onClick={() => { trustKey(p.id, p.publicKey); setTrusted(trusted + 1); }}>{t.verified}</button>
        </Notice>
      ))}
      <div aria-live="polite" className="max-h-96 space-y-2 overflow-auto">
        {query.data?.map((m) => (
          <div key={m.id} className={`rounded-xl border-2 p-2 text-sm ${m.sender_id === state.me ? 'ml-8 border-green-600' : 'mr-8 border-black dark:border-white'}`}>
            <p className="text-xs font-bold">{state.people.find((p) => p.id === m.sender_id)?.name ?? '—'} · {new Date(m.at).toLocaleString(lang === 'en' ? 'en-GB' : 'cs-CZ', { timeZone: 'Europe/Prague', dateStyle: 'short', timeStyle: 'short' })}</p>
            <p className="whitespace-pre-line break-words">{m.text}</p>
            {m.sender_id === state.me ? <button type="button" className="text-xs underline" onClick={() => void post({ action: 'delete', message: m.id }).then(() => query.refetch())}>{t.delete}</button> : null}
          </div>
        ))}
      </div>
      {room.key ? (
        <form onSubmit={send} className="space-y-2">
          <textarea name="text" required maxLength={4000} rows={2} aria-label={t.message} placeholder={t.message} className={inputClass} />
          {error ? <Notice tone="error">{t.error}</Notice> : null}
          <button type="submit" className={primaryButtonClass}>{t.send}</button>
        </form>
      ) : null}
      <details className="text-sm">
        <summary className="cursor-pointer font-bold">{t.members} ({room.members.length})</summary>
        {members.map((p) => <p key={p.id}>{p.name} <span className="font-mono text-xs">{prints[p.id]}</span></p>)}
        {room.raw ? [...stale, ...invitable].map((p) => <button key={p.id} type="button" className={`${smallButtonClass} mr-2`} onClick={() => void share(p)}>{fmt(stale.includes(p) ? t.restoreFor : t.invite, { name: p.name })}</button>) : null}
        <button type="button" className={smallButtonClass} onClick={() => window.confirm(t.leaveConfirm) && void post({ action: 'leave', room: room.id }).then(onChange)}>{t.leave}</button>
      </details>
    </section>
  );
}
