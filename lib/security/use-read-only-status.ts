'use client';

import { useCallback, useEffect, useState } from 'react';
import type { PublicReadOnlyStatus } from '@/lib/security/read-only';

/** Událost, kterou vyšle UI po změně režimu (GodModeTab), aby se indikátory hned obnovily. */
export const READ_ONLY_CHANGED_EVENT = 'pupen:read-only-changed';

const POLL_MS = 60_000;

/** Klientský stav krizového Read-Only režimu (veřejný endpoint, pravidelné obnovování). */
export function useReadOnlyStatus(enabled = true) {
  const [status, setStatus] = useState<PublicReadOnlyStatus | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/security/read-only', { cache: 'no-store' });
      if (!res.ok) return;
      const json = (await res.json().catch(() => null)) as (PublicReadOnlyStatus & { ok?: boolean }) | null;
      if (!json) return;
      setStatus({
        active: json.active === true,
        reason_cs: json.reason_cs ?? null,
        reason_en: json.reason_en ?? null,
        enabled_at: json.enabled_at ?? null,
        auto_disable_at: json.auto_disable_at ?? null,
        next_change_at: json.next_change_at ?? null,
      });
    } catch {}
  }, []);

  // Plánované okno: obnovit stav přesně v okamžiku zapnutí/vypnutí (ne až při dalším 60s pollingu).
  const nextChangeAt = status?.next_change_at || null;
  useEffect(() => {
    if (!enabled || !nextChangeAt) return;
    const at = Date.parse(nextChangeAt);
    if (!Number.isFinite(at)) return;
    const delay = at - Date.now() + 1500;
    if (delay <= 0 || delay > 24 * 60 * 60 * 1000) return;
    const timer = setTimeout(refresh, delay);
    return () => clearTimeout(timer);
  }, [enabled, nextChangeAt, refresh]);

  useEffect(() => {
    if (!enabled) return;
    refresh();
    const timer = setInterval(refresh, POLL_MS);
    const onChange = () => refresh();
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    window.addEventListener(READ_ONLY_CHANGED_EVENT, onChange);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      window.removeEventListener(READ_ONLY_CHANGED_EVENT, onChange);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled, refresh]);

  return { status, refresh };
}
