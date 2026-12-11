'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { Utensils } from 'lucide-react';
import type { CanteenDish } from '@/lib/canteen/types';

type Venue = { id: string; name: string; operator_name: string; source_url: string | null; opening_hours: string | null; has_menu: boolean; items: CanteenDish[]; updated_at: string | null };
type Data = { enabled: boolean; date?: string; weekend?: boolean; closed?: boolean; venues: Venue[] };

const CONTACT = 'tech@pupen.org';
const czk = (n?: number | null) => (n ? `${n} Kč` : '');

export default function MenzaPage() {
  const lang = ((useParams()?.lang as string) || 'cs') === 'en' ? 'en' : 'cs';
  const tx = (cs: string, en: string) => (lang === 'en' ? en : cs);
  const [data, setData] = useState<Data | null>(null);

  useEffect(() => {
    fetch('/api/menu')
      .then((r) => r.json())
      .then(setData)
      .catch(() => setData({ enabled: false, venues: [] }));
  }, []);

  const withMenu = (data?.venues || []).filter((v) => v.has_menu);
  const without = (data?.venues || []).filter((v) => !v.has_menu);
  const fmtTime = (iso: string | null) => (iso ? new Date(iso).toLocaleString(lang === 'en' ? 'en-GB' : 'cs-CZ', { timeZone: 'Europe/Prague', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

  return (
    <div className="min-h-screen bg-stone-50 py-24 px-6">
      <div className="max-w-4xl mx-auto space-y-8">
        <div className="text-center space-y-3">
          <h1 className="text-5xl font-black text-stone-900 uppercase tracking-tighter">{tx('Menu menzy a bufetů', 'Canteen & buffet menu')}</h1>
          <p className="text-lg text-stone-500 font-medium">{tx('Co se dnes vaří v areálu ČZU.', 'What is on the menu on the ČZU campus today.')}</p>
        </div>

        {data && !data.enabled ? (
          <div className="bg-white border rounded-3xl p-8 text-center text-stone-600 font-medium">{tx('Jídelníčky se připravují.', 'Menus are being prepared.')}</div>
        ) : null}

        {data?.enabled && data.closed ? (
          <div className="bg-white border rounded-3xl p-8 text-center text-stone-700 font-bold">{tx('O víkendu se nevaří.', 'Closed on weekends.')}</div>
        ) : null}

        {data?.enabled && !data.closed && !withMenu.length ? (
          <div className="bg-white border rounded-3xl p-8 text-center text-stone-600 font-medium">{tx('Dnešní menu zatím není k dispozici.', "Today's menu is not available yet.")}</div>
        ) : null}

        <div className="grid md:grid-cols-2 gap-6">
          {withMenu.map((v) => {
            const cats = Array.from(new Set(v.items.map((i) => i.category)));
            return (
              <div key={v.id} className="bg-white border rounded-3xl p-6 shadow-sm">
                <h2 className="flex items-center gap-2 text-2xl font-black text-stone-900"><Utensils size={20} /> {v.name}</h2>
                <div className="text-xs text-stone-500 mb-4">
                  {tx('Provozovatel', 'Operator')}: {v.operator_name}
                  {v.opening_hours ? ` · ${v.opening_hours}` : ''}
                </div>
                {cats.map((c) => (
                  <div key={c} className="mb-3">
                    <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 flex justify-between">
                      <span>{c}</span>
                      <span className="flex gap-4"><span>{tx('Běžná', 'Regular')}</span><span>{tx('Student', 'Student')}</span></span>
                    </div>
                    <ul className="divide-y divide-stone-100">
                      {v.items.filter((i) => i.category === c).map((i, idx) => (
                        <li key={idx} className="py-2 flex items-start justify-between gap-3">
                          <div>
                            <div className="font-bold text-stone-900">{i.name}</div>
                            {i.allergens ? <div className="text-xs text-stone-500">{tx('Alergeny', 'Allergens')}: {i.allergens}</div> : null}
                          </div>
                          <div className="shrink-0 flex gap-4 text-right">
                            <span className="text-stone-700 font-bold w-14">{czk(i.price_regular)}</span>
                            <span className="font-black text-green-700 w-14">{czk(i.price_student)}</span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
                <div className="mt-4 flex items-center justify-between gap-2 text-xs text-stone-500">
                  <span>{v.updated_at ? `${tx('Aktualizováno', 'Updated')}: ${fmtTime(v.updated_at)}` : ''}</span>
                  {v.source_url ? (
                    <a href={v.source_url} target="_blank" rel="noopener noreferrer" className="font-bold text-green-700 hover:underline">
                      {tx('Přejít na původní jídelníček ↗', 'Go to the original menu ↗')}
                    </a>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>

        {data?.enabled && !data.closed && without.length ? (
          <p className="text-xs text-stone-400 text-center">
            {tx('Dnešní menu zatím nemáme: ', 'No menu for today yet: ')}
            {without.map((v, i) => (
              <span key={v.id}>
                {i ? ', ' : ''}
                {v.source_url ? <a href={v.source_url} target="_blank" rel="noopener noreferrer" className="hover:underline">{v.name} ↗</a> : v.name}
              </span>
            ))}
          </p>
        ) : null}

        {data?.enabled ? (
          <p className="text-xs text-stone-400 text-center leading-relaxed">
            {tx(
              'Údaje jsou zpracovány pro informační účely studentů. Aktuální nabídku a ceny ověřujte u původního provozovatele.',
              'The data is processed for students’ information only. Please verify the current offer and prices with the original operator.',
            )}{' '}
            {tx('Provozovatelé mohou požádat o opravu nebo vyřazení na ', 'Operators can request a correction or removal at ')}
            <a href={`mailto:${CONTACT}`} className="underline">{CONTACT}</a>.
          </p>
        ) : null}
      </div>
    </div>
  );
}
