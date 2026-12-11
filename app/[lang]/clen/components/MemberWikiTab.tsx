'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, BookOpen, Loader2, Search } from 'lucide-react';
import { authJson } from '@/lib/http/auth-fetch';

type Item = { id: string; category: string; title: string; visibility: string; updated_at: string };
type Article = Item & { content: string };

const card = 'bg-white dark:bg-stone-900 p-6 md:p-8 rounded-[3rem] border border-stone-100 dark:border-stone-800 shadow-sm';

export default function MemberWikiTab({ lang }: { lang: string }) {
  const en = lang === 'en';
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const list = useQuery({ queryKey: ['member_wiki', q], queryFn: () => authJson<{ articles: Item[] }>(`/api/member/wiki?q=${encodeURIComponent(q)}`) });
  const detail = useQuery({ queryKey: ['member_wiki_item', openId], enabled: !!openId, queryFn: () => authJson<{ article: Article }>(`/api/member/wiki?id=${openId}`) });

  if (openId) {
    const a = detail.data?.article;
    return (
      <div className={card}>
        <button className="inline-flex items-center gap-1 text-xs font-black uppercase tracking-widest text-stone-500 mb-4" onClick={() => setOpenId(null)}><ArrowLeft size={14} /> {en ? 'Back' : 'Zpět'}</button>
        {!a ? <Loader2 className="animate-spin text-stone-300" /> : (
          <>
            <div className="text-[10px] font-black uppercase tracking-widest text-stone-400">{a.category}</div>
            <h2 className="text-2xl font-black text-stone-900 dark:text-white mb-4">{a.title}</h2>
            <div className="prose prose-stone dark:prose-invert max-w-none whitespace-pre-wrap" dangerouslySetInnerHTML={{ __html: a.content }} />
          </>
        )}
      </div>
    );
  }

  const groups = new Map<string, Item[]>();
  for (const a of list.data?.articles || []) groups.set(a.category, [...(groups.get(a.category) || []), a]);

  return (
    <div className={card}>
      <h2 className="text-2xl font-black text-stone-900 dark:text-white flex items-center gap-2"><BookOpen /> Pupen Wiki</h2>
      <div className="relative mt-4 max-w-md">
        <Search size={14} className="absolute left-3 top-3 text-stone-400" />
        <input className="w-full bg-stone-50 border border-stone-200 rounded-xl pl-9 pr-3 py-2 text-sm font-bold outline-none focus:ring-2 focus:ring-green-500" placeholder={en ? 'Search…' : 'Hledat…'} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {list.isLoading ? <Loader2 className="animate-spin text-stone-300 mt-6" /> : null}
      <div className="mt-6 space-y-6">
        {[...groups.entries()].map(([cat, items]) => (
          <div key={cat}>
            <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 mb-2">{cat}</div>
            <ul className="space-y-1">
              {items.map((a) => (
                <li key={a.id}>
                  <button className="text-left font-bold text-stone-800 dark:text-stone-100 hover:text-green-600" onClick={() => setOpenId(a.id)}>
                    {a.title}{a.visibility === 'board' ? <span className="ml-2 text-[9px] uppercase tracking-widest text-amber-600">{en ? 'board' : 'výbor'}</span> : null}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {!list.isLoading && !groups.size ? <p className="text-sm text-stone-500">{en ? 'No articles found.' : 'Nic nenalezeno.'}</p> : null}
      </div>
    </div>
  );
}
