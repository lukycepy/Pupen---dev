'use client';

import React, { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import Portal from './ui/Portal';

/** Nejdéle, co lišta „visí“, když navigace nedoběhne (zrušená, chyba, stejná URL…). */
const MAX_PENDING_MS = 10_000;

/** Interní odkaz, po jehož klepnutí se změní stránka (ne nová karta, kotva, stažení, cizí web…). */
function navigationTarget(e: MouseEvent): URL | null {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return null;
  const el = e.target instanceof Element ? e.target.closest('a[href]') : null;
  if (!(el instanceof HTMLAnchorElement)) return null;
  if (el.target && el.target !== '_self') return null;
  if (el.hasAttribute('download')) return null;
  let url: URL;
  try {
    url = new URL(el.href, window.location.href);
  } catch {
    return null;
  }
  if (url.origin !== window.location.origin) return null;
  if (url.pathname.startsWith('/api/')) return null;
  // Lišta dobíhá podle usePathname → změna jen query/hash by ji nechala viset.
  if (url.pathname === window.location.pathname) return null;
  return url;
}

/**
 * Tenká lišta navigace. Startuje hned po klepnutí na interní odkaz (na mobilu je jinak mezi dotykem a
 * stažením další stránky několik set ms bez jakékoli odezvy a tlačítko působí, že nereaguje) a dobíhá
 * po změně cesty.
 */
export default function RouteLoadingBar() {
  const pathname = usePathname();
  const [visible, setVisible] = useState(false);
  const [progress, setProgress] = useState(0);
  const timeouts = useRef<number[]>([]);
  const firstRender = useRef(true);

  const clearTimers = () => {
    timeouts.current.forEach((t) => window.clearTimeout(t));
    timeouts.current = [];
  };

  // Start při klepnutí na odkaz.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (!navigationTarget(e)) return;
      clearTimers();
      setVisible(true);
      setProgress(0.15);
      timeouts.current.push(
        window.setTimeout(() => setProgress(0.45), 120),
        window.setTimeout(() => setProgress(0.7), 600),
        window.setTimeout(() => setProgress(0.85), 2000),
        window.setTimeout(() => {
          setVisible(false);
          setProgress(0);
        }, MAX_PENDING_MS),
      );
    };
    // Capture: Next <Link> volá preventDefault() (klientská navigace), v bublání by klik nešel rozpoznat.
    // Pokud navigace neproběhne (handler ji zruší), lišta se schová nejpozději po MAX_PENDING_MS.
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);

  // Dokončení po změně cesty.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    clearTimers();
    setVisible(true);
    setProgress(1);
    timeouts.current.push(
      window.setTimeout(() => {
        setVisible(false);
        setProgress(0);
      }, 250),
    );
  }, [pathname]);

  useEffect(() => () => clearTimers(), []);

  if (!visible) return null;

  return (
    <Portal>
      <div className="pointer-events-none fixed left-0 top-0 w-full h-[3px] z-[10003] bg-transparent">
        <div
          className="h-full bg-green-600 origin-left transition-transform duration-300 ease-out"
          style={{ transform: `scaleX(${progress})` }}
          aria-hidden="true"
        />
      </div>
    </Portal>
  );
}
