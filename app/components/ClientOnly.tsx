'use client';

import React, { useSyncExternalStore } from 'react';

const subscribe = () => () => {};

/**
 * `false` při SSR i při hydrataci (stejný výstup jako server), `true` až po ní.
 * Bezpečnější než `useState + useEffect`: nevyvolá hydratační nesoulad a nepotřebuje efekt.
 */
export function useHydrated() {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}

/**
 * Obsah vykreslí až po hydrataci; do té doby (i v SSR HTML) zobrazí `fallback`.
 *
 * Použití: interaktivní části, do kterých před hydratací zasahují rozšíření prohlížeče
 * (správci hesel vkládají ikony/kontejnery k polím e-mail/heslo) – React by jinak hlásil
 * „Minified React error #418“ (server rendered HTML didn't match the client).
 */
export default function ClientOnly({ children, fallback = null }: { children: React.ReactNode; fallback?: React.ReactNode }) {
  return useHydrated() ? <>{children}</> : <>{fallback}</>;
}
