'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { authJson } from '@/lib/http/auth-fetch';
import AdminModuleHeader from './ui/AdminModuleHeader';
import AdminPanel from './ui/AdminPanel';

type Data = { presets: string[]; counts: Record<string, number>; members: Array<{ id: string; name: string; email: string | null; skills: string[] }> };

export default function SkillMatrixTab({ lang }: { lang: string }) {
  const en = lang === 'en';
  const [selected, setSelected] = useState<string[]>([]);
  const q = useQuery({
    queryKey: ['admin_skills', selected],
    queryFn: () => authJson<Data>(`/api/admin/skills${selected.length ? `?${selected.map((s) => `skill=${encodeURIComponent(s)}`).join('&')}` : ''}`),
  });
  const d = q.data;
  const all = Array.from(new Set([...(d?.presets || []), ...Object.keys(d?.counts || {}), ...selected]));
  const toggle = (s: string) => setSelected((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]));

  return (
    <div className="space-y-6">
      <AdminModuleHeader title="Skill Matrix" description={en ? 'Who can do what. Select one or more skills to filter members.' : 'Kdo z členů co umí. Vyberte dovednosti a filtrujte členy.'} />
      <AdminPanel className="p-6">
        <div className="flex flex-wrap gap-2">
          {all.map((s) => (
            <button key={s} onClick={() => toggle(s)} className={`rounded-full px-3 py-1.5 text-xs font-black border transition ${selected.includes(s) ? 'bg-green-600 text-white border-green-600' : 'bg-white text-stone-600 border-stone-200 hover:bg-stone-50'}`}>
              {s}{d?.counts?.[s] ? ` · ${d.counts[s]}` : ''}
            </button>
          ))}
        </div>
      </AdminPanel>
      <AdminPanel className="p-6">
        {q.isLoading ? <Loader2 className="animate-spin text-stone-300" /> : (
          <ul className="divide-y divide-stone-100 text-sm">
            {(d?.members || []).map((m) => (
              <li key={m.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                <span><b>{m.name}</b>{m.email ? <span className="text-stone-400"> · {m.email}</span> : null}</span>
                <span className="flex flex-wrap gap-1">{m.skills.map((s) => <span key={s} className="rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-black">{s}</span>)}</span>
              </li>
            ))}
            {!d?.members?.length ? <li className="py-2 text-stone-500">{en ? 'No members found.' : 'Nikdo nenalezen.'}</li> : null}
          </ul>
        )}
      </AdminPanel>
    </div>
  );
}
