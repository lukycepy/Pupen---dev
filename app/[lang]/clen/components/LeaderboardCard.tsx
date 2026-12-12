'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Loader2, Trophy } from 'lucide-react';
import { authJson } from '@/lib/http/auth-fetch';
import { useDictionary } from '@/app/context/DictionaryContext';

type Entry = { rank: number; name: string; points: number; isMe: boolean };
type Board = { period: 'semester' | 'year' | 'all'; participants: number; entries: Entry[]; me: Entry | null };

const card = 'bg-white dark:bg-stone-900 p-6 md:p-8 rounded-[3rem] border border-stone-100 dark:border-stone-800 shadow-sm';
const tab = (on: boolean) =>
  `rounded-xl px-3 py-2 text-[10px] font-black uppercase tracking-widest transition ${on ? 'bg-green-600 text-white' : 'border border-stone-200 bg-white text-stone-700 hover:bg-stone-50'}`;

export default function LeaderboardCard() {
  const t = useDictionary().leaderboard;
  const [period, setPeriod] = useState<Board['period']>('semester');
  const q = useQuery({ queryKey: ['member_leaderboard', period], queryFn: () => authJson<Board>(`/api/member/leaderboard?period=${period}`) });
  const d = q.data;
  const meInTop = !!d?.entries.some((e) => e.isMe);

  return (
    <div className={card}>
      <div className="flex items-center justify-between gap-4 flex-wrap mb-4">
        <div>
          <h3 className="text-xl font-black text-stone-900 dark:text-white flex items-center gap-2"><Trophy className="text-amber-500" size={20} /> {t.title}</h3>
          <p className="text-sm text-stone-500">{t.subtitle}</p>
        </div>
        <div className="flex gap-2">
          {(['semester', 'year', 'all'] as const).map((p) => (
            <button key={p} type="button" className={tab(period === p)} onClick={() => setPeriod(p)}>{t.periods[p]}</button>
          ))}
        </div>
      </div>
      {q.isLoading ? <Loader2 className="animate-spin text-stone-300" /> : null}
      {q.isError ? <p className="text-sm font-bold text-red-600">{t.loadFailed}</p> : null}
      {d ? (
        d.entries.length ? (
          <ol className="divide-y divide-stone-100 dark:divide-stone-800">
            {d.entries.map((e) => (
              <li key={`${e.rank}-${e.name}-${e.points}`} className={`py-2 flex items-center justify-between gap-3 ${e.isMe ? 'font-black text-green-700 dark:text-green-400' : ''}`}>
                <span className="flex items-center gap-3">
                  <span className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs font-black ${e.rank <= 3 ? 'bg-amber-100 text-amber-800' : 'bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-300'}`}>{e.rank}</span>
                  <span className="font-bold">{e.name}{e.isMe ? ` (${t.you})` : ''}</span>
                </span>
                <span className="font-black">{e.points.toLocaleString()} {t.points}</span>
              </li>
            ))}
            {d.me && !meInTop ? (
              <li className="py-2 flex items-center justify-between gap-3 font-black text-green-700 dark:text-green-400">
                <span>#{d.me.rank} · {t.you}</span>
                <span>{d.me.points.toLocaleString()} {t.points}</span>
              </li>
            ) : null}
          </ol>
        ) : (
          <p className="text-sm text-stone-500">{t.empty}</p>
        )
      ) : null}
      {d ? <p className="mt-3 text-xs text-stone-400">{t.participants.replace('{count}', String(d.participants))}</p> : null}
    </div>
  );
}
