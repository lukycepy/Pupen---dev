import type { TrackKind } from '@/lib/analytics';

/** Odeslání anonymní události z prohlížeče; neaktivní, dokud měření nezapne komponenta AppShell. */
let enabled = false;
export const enableTracking = (on: boolean) => {
  enabled = on;
};

export function track(kind: TrackKind, value?: number): void {
  if (!enabled || typeof navigator === 'undefined') return;
  const q = new URLSearchParams(window.location.search);
  const body = JSON.stringify({ kind, path: window.location.pathname, source: q.get('utm_source') ?? undefined, campaign: q.get('utm_campaign') ?? undefined, value });
  navigator.sendBeacon?.('/api/track', new Blob([body], { type: 'application/json' }));
}
