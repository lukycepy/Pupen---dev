'use client';

import React from 'react';
import Link from 'next/link';
import { MapPin, ExternalLink } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';

const PLACE_KEYS = ['fappz', 'aula', 'menza', 'library', 'dorms'] as const;
const MAP_QUERY: Record<(typeof PLACE_KEYS)[number], string> = {
  fappz: 'Fakulta agrobiologie, potravinových a přírodních zdrojů ČZU, Kamýcká 129, Praha-Suchdol',
  aula: 'Aula ČZU, Kamýcká 129, Praha-Suchdol',
  menza: 'Menza ČZU, Kamýcká 129, Praha-Suchdol',
  library: 'Studijní a informační centrum ČZU, Kamýcká 129, Praha-Suchdol',
  dorms: 'Koleje ČZU, Kamýcká, Praha-Suchdol',
};

/** Kde nás najdete: klíčová místa akcí na kampusu ČZU v Suchdole (čistě informační). */
export default function CampusPlacesCard({ lang }: { lang: string }) {
  const t = useDictionary().campusPlaces;
  const places = t.places as Record<string, { name: string; desc: string }>;
  return (
    <section aria-labelledby="campus-places" className="py-20 bg-white dark:bg-black border-t border-stone-200 dark:border-stone-800">
      <div className="max-w-5xl mx-auto px-6">
        <h2 id="campus-places" className="text-3xl font-bold text-black dark:text-white flex items-center gap-3"><MapPin className="text-green-600" /> {t.title}</h2>
        <p className="mt-2 text-stone-600 dark:text-stone-300">{t.subtitle}</p>
        <address className="not-italic mt-4 text-sm font-bold text-stone-800 dark:text-stone-200">{t.address}</address>
        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {PLACE_KEYS.map((k) => (
            <li key={k} className="rounded-3xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-900 p-5">
              <div className="font-black text-stone-900 dark:text-white">{places[k]?.name}</div>
              <p className="mt-1 text-sm text-stone-600 dark:text-stone-300">{places[k]?.desc}</p>
              <a
                href={`https://mapy.cz/zakladni?q=${encodeURIComponent(MAP_QUERY[k])}`}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 inline-flex items-center gap-1 text-xs font-black text-green-700 dark:text-green-400 hover:underline"
              >
                {t.openMap} <ExternalLink size={12} />
              </a>
            </li>
          ))}
        </ul>
        <Link href={`/${lang}/mapa`} className="mt-6 inline-flex items-center gap-2 rounded-2xl border-2 border-black dark:border-white px-5 py-3 text-sm font-black text-black dark:text-white hover:bg-green-50 dark:hover:bg-green-950 transition">
          <MapPin size={16} /> {t.campusMap}
        </Link>
      </div>
    </section>
  );
}
