'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Loader2, UserCheck } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authJson } from '@/lib/http/auth-fetch';

export type ProxyVote = {
  id: string;
  allow_proxy: boolean;
  proxy_open: boolean;
  proxy_deadline: string;
  max_proxies: number;
  my_proxy: { id: string; name: string } | null;
  my_ballot: unknown;
  representing: Array<{ id: string; name: string }>;
};

type Candidate = { id: string; name: string; available: boolean; held: number };

export default function VotingProxyPanel({ vote, lang, onChanged }: { vote: ProxyVote; lang: string; onChanged: () => void }) {
  const t = useDictionary().memberVoting;
  const { showToast } = useToast();
  const [choosing, setChoosing] = useState(false);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const locale = lang === 'en' ? 'en-US' : 'cs-CZ';
  const canEdit = vote.allow_proxy && vote.proxy_open && !vote.my_ballot && vote.representing.length === 0;

  const candidates = useQuery({
    queryKey: ['vote_candidates', vote.id],
    queryFn: () => authJson<{ candidates: Candidate[] }>(`/api/voting/${vote.id}/candidates`),
    enabled: choosing,
  });

  const run = async (fn: () => Promise<unknown>, okMsg: string) => {
    setBusy(true);
    try {
      await fn();
      showToast(okMsg, 'success');
      setChoosing(false);
      onChanged();
    } catch (e) {
      const code = e instanceof Error ? e.message : '';
      showToast((t.errors as Record<string, string>)[code] || code, 'error');
    } finally {
      setBusy(false);
    }
  };

  const grant = (proxyId: string) =>
    run(() => authJson(`/api/voting/${vote.id}/proxy`, { method: 'POST', json: { proxyId } }), t.proxyGranted);
  const revoke = () => run(() => authJson(`/api/voting/${vote.id}/proxy`, { method: 'DELETE' }), t.proxyRevoked);

  const q = search.trim().toLowerCase();
  const list = (candidates.data?.candidates || []).filter((c) => !q || c.name.toLowerCase().includes(q));
  const btn = 'rounded-xl px-4 py-2 text-[10px] font-black uppercase tracking-widest transition disabled:opacity-50';

  if (!vote.allow_proxy) return <p className="text-xs font-bold text-stone-400">{t.proxyNotAllowed}</p>;

  return (
    <div className="rounded-2xl border border-stone-100 dark:border-stone-800 bg-stone-50 dark:bg-stone-900 p-4 space-y-3">
      <div className="flex items-center gap-2 font-black text-stone-900 dark:text-stone-100 text-sm">
        <UserCheck size={16} className="text-green-600" />
        {t.proxyTitle}
      </div>
      <p className="text-xs text-stone-500 font-medium">
        {t.proxyHint
          .replace('{deadline}', new Date(vote.proxy_deadline).toLocaleString(locale))
          .replace('{max}', String(vote.max_proxies))}
      </p>
      {!vote.proxy_open ? <p className="text-xs font-bold text-amber-700">{t.proxyClosed}</p> : null}

      {vote.representing.length ? (
        <p className="text-sm font-bold text-stone-700 dark:text-stone-200">
          {t.representing}: {vote.representing.map((r) => r.name).join(', ')}
        </p>
      ) : null}

      <p className="text-sm font-bold text-stone-700 dark:text-stone-200">
        {vote.my_proxy ? `${t.proxyCurrent}: ${vote.my_proxy.name}` : t.proxyNone}
      </p>

      {canEdit ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => setChoosing((v) => !v)} className={`${btn} bg-green-600 text-white hover:bg-green-700`}>
            {vote.my_proxy ? t.proxyChange : t.proxyChoose}
          </button>
          {vote.my_proxy ? (
            <button type="button" disabled={busy} onClick={revoke} className={`${btn} border border-stone-200 bg-white text-stone-700 hover:bg-stone-50`}>
              {t.proxyRevoke}
            </button>
          ) : null}
        </div>
      ) : null}

      {choosing ? (
        <div className="space-y-2">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.proxySearch}
            className="w-full bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-800 rounded-xl px-4 py-2 text-sm font-bold outline-none focus:ring-2 focus:ring-green-500"
          />
          {candidates.isLoading ? (
            <div className="py-4 flex justify-center"><Loader2 className="animate-spin text-stone-300" /></div>
          ) : (
            <div className="max-h-56 overflow-y-auto divide-y divide-stone-100 dark:divide-stone-800">
              {list.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  disabled={!c.available || busy}
                  onClick={() => grant(c.id)}
                  className="w-full flex items-center justify-between py-2 px-2 text-left text-sm font-bold text-stone-700 dark:text-stone-200 hover:bg-white dark:hover:bg-stone-950 disabled:opacity-40"
                >
                  <span>{c.name}</span>
                  {!c.available ? <span className="text-[10px] uppercase text-stone-400">{t.proxyFull}</span> : null}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
