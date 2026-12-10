'use client';

import React, { useState } from 'react';
import { Instagram } from 'lucide-react';
import Image from 'next/image';
import type { InstagramFeedPost } from '@/lib/site/instagram-feed';

export default function InstagramFeedGrid({ url, handle, posts = [] }: { url?: string; handle?: string; posts?: InstagramFeedPost[] }) {
  const href = url || 'https://instagram.com/pupenfappz/';
  const label = handle || '@pupenfappz';
  // Dlaždice, jejichž obrázek se nenačetl (např. expirovaný odkaz z Instagram CDN), skryjeme – žádné prázdné boxy.
  const [broken, setBroken] = useState<Record<string, true>>({});
  const tiles = posts
    .filter((post) => post?.href && post?.image_url && !broken[post.image_url])
    .slice(0, 6);
  // Lichý počet by na mobilu (2 sloupce) nechal díru → zarovnáme na sudý počet.
  const visibleTiles = tiles.length > 1 && tiles.length % 2 === 1 ? tiles.slice(0, tiles.length - 1) : tiles;
  return (
    <section className="py-20 px-6 max-w-6xl mx-auto bg-white dark:bg-black">
      <div className="flex items-end justify-between gap-6 mb-10">
        <div>
          <div className="text-[10px] font-black uppercase tracking-[0.3em] text-stone-400 dark:text-stone-500 mb-3">Instagram</div>
          <h2 className="text-3xl md:text-5xl font-black text-black dark:text-white tracking-tight">Pupen v obrazech</h2>
        </div>
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="hidden sm:inline-flex items-center gap-2 bg-black dark:bg-white text-white dark:text-black px-6 py-3 rounded-xl font-bold hover:bg-green-600 dark:hover:bg-green-500 hover:text-white dark:hover:text-white transition border-2 border-black dark:border-white hover:border-green-600 dark:hover:border-green-500"
        >
          <Instagram size={18} />
          {label}
        </a>
      </div>

      {visibleTiles.length > 0 ? (
        <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
          {visibleTiles.map((post, i) => (
            <a
              key={`${post.href}-${i}`}
              href={post.href}
              target="_blank"
              rel="noopener noreferrer"
              className="group relative aspect-square rounded-[2rem] bg-green-50 dark:bg-green-950 border-2 border-black dark:border-white overflow-hidden transition"
            >
              <Image
                src={`/api/image-proxy?url=${encodeURIComponent(post.image_url)}`}
                alt={post.alt || 'Instagram'}
                fill
                sizes="(max-width: 768px) 50vw, 33vw"
                className="object-cover transition duration-300 group-hover:scale-105"
                onError={() => setBroken((prev) => ({ ...prev, [post.image_url]: true }))}
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent opacity-70 transition group-hover:opacity-90" />
              <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-3 p-4 text-white">
                <div className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-widest">
                  <Instagram size={16} />
                  Otevřít
                </div>
              </div>
            </a>
          ))}
        </div>
      ) : (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="group flex flex-col sm:flex-row items-center gap-6 rounded-[2.5rem] border-2 border-black dark:border-white bg-green-50 dark:bg-green-950 p-8 sm:p-10 text-center sm:text-left transition hover:border-green-600 dark:hover:border-green-400"
        >
          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border-2 border-black dark:border-white bg-white dark:bg-black text-green-600 dark:text-green-400">
            <Instagram size={30} />
          </div>
          <div className="flex-1">
            <div className="text-lg font-black text-black dark:text-white">Fotky z akcí najdeš na našem Instagramu</div>
            <div className="mt-1 text-sm font-medium text-stone-600 dark:text-stone-300">Sleduj {label} a nic ti neuteče.</div>
          </div>
          <span className="inline-flex items-center gap-2 rounded-xl bg-black dark:bg-white px-5 py-3 text-[10px] font-black uppercase tracking-widest text-white dark:text-black transition group-hover:bg-green-600 dark:group-hover:bg-green-500">
            Otevřít Instagram
          </span>
        </a>
      )}

      {visibleTiles.length > 0 ? (
      <div className="mt-8 sm:hidden">
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 bg-black dark:bg-white text-white dark:text-black px-6 py-3 rounded-xl font-bold hover:bg-green-600 dark:hover:bg-green-500 hover:text-white dark:hover:text-white transition border-2 border-black dark:border-white hover:border-green-600 dark:hover:border-green-500"
        >
          <Instagram size={18} />
          {label}
        </a>
      </div>
      ) : null}
    </section>
  );
}
