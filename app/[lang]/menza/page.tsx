'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { Utensils } from 'lucide-react';

type Item = { name: string; price?: string; note?: string };
type Venue = { venue: string; menu_date: string; items: Item[]; updated_at: string };

export default function MenzaPage() {
  const lang = ((useParams()?.lang as string) || 'cs') === 'en' ? 'en' : 'cs';
  const tx = (cs: string, en: string) => (lang === 'en' ? en : cs);
  const [data, setData] = useState<{ date: string | null; stale: boolean; venues: Venue[] } | null>(null);

  useEffect(() => {
    fetch('/api/menu')
      .then((r) => r.json())
      .then(setData)
      .catch(() => setData({ date: null, stale: false, venues: [] }));
  }, []);

  return (
    <div className="min-h-screen bg-stone-50 py-24 px-6">
      <div className="max-w-4xl mx-auto space-y-8">
        <div className="text-center space-y-3">
          <h1 className="text-5xl font-black text-stone-900 uppercase tracking-tighter">{tx('Menu menzy a bufetů', 'Canteen & buffet menu')}</h1>
          <p className="text-lg text-stone-500 font-medium">{tx('Co se dnes vaří v areálu ČZU.', 'What is on the menu on the ČZU campus today.')}</p>
        </div>
        {data?.stale ? (
          <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-2xl p-4 text-sm font-bold text-center">
            {tx(`Dnešní menu zatím není k dispozici, zobrazuji poslední dostupné (${data.date}).`, `Today's menu is not available yet, showing the latest one (${data.date}).`)}
          </div>
        ) : null}
        {data && !data.venues.length ? (
          <div className="bg-white border rounded-3xl p-8 text-center text-stone-600 font-medium">{tx('Menu zatím není zveřejněné.', 'No menu has been published yet.')}</div>
        ) : null}
        <div className="grid md:grid-cols-2 gap-6">
          {(data?.venues || []).map((v) => (
            <div key={v.venue} className="bg-white border rounded-3xl p-6 shadow-sm">
              <h2 className="flex items-center gap-2 text-2xl font-black text-stone-900 mb-4"><Utensils size={20} /> {v.venue}</h2>
              <ul className="divide-y divide-stone-100">
                {v.items.map((i, idx) => (
                  <li key={idx} className="py-2 flex items-start justify-between gap-3">
                    <div>
                      <div className="font-bold text-stone-900">{i.name}</div>
                      {i.note ? <div className="text-xs text-stone-500">{i.note}</div> : null}
                    </div>
                    {i.price ? <div className="font-black text-green-700 shrink-0">{i.price}</div> : null}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
