/* eslint-disable @next/next/no-img-element -- obrázky z vlastního úložiště (self-hosted Supabase) mají proměnný host */
import React from 'react';

/** Úvodní obrázek článku nebo akce. Bez obrázku zelená plocha s ikonou (dekorace, pro čtečky skrytá). */
export default function Cover({ src, alt = '', className = '', fallback }: { src: string | null; alt?: string; className?: string; fallback?: React.ReactNode }) {
  if (!src) {
    return (
      <div className={`flex items-center justify-center bg-green-50 text-green-700 dark:bg-green-950 dark:text-green-400 ${className}`} aria-hidden="true">
        {fallback}
      </div>
    );
  }
  return <img src={src} alt={alt} loading="lazy" decoding="async" referrerPolicy="no-referrer" className={`object-cover ${className}`} />;
}

/** Miniatura k nahranému obrázku (.w.webp → .w.thumb.webp); jiné adresy beze změny. */
export const thumbUrl = (url: string | null) => url?.replace(/\.w\.webp$/, '.w.thumb.webp') ?? null;
