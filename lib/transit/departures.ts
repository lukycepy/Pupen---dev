export const TRANSIT_STOPS = ['Zemědělská univerzita', 'Suchdol', 'Dejvická'] as const;
export const TRANSIT_LINES = ['107', '147'] as const;

export type TransitDeparture = {
  line: string;
  headsign: string;
  stop: string;
  platform: string | null;
  departureAt: string;
  minutes: number;
  delayMinutes: number | null;
};

export type TransitResult =
  | { status: 'ok'; fetchedAt: string; departures: TransitDeparture[] }
  | { status: 'unconfigured' | 'unavailable'; fetchedAt: string; departures: [] };

const CACHE_MS = 30_000;
let cache: { at: number; value: TransitResult } | null = null;

type GolemioDeparture = {
  departure_timestamp?: { predicted?: string | null; scheduled?: string | null };
  delay?: { is_available?: boolean; minutes?: number | null } | null;
  route?: { short_name?: string | null };
  trip?: { headsign?: string | null };
  stop?: { platform_code?: string | null };
};

async function fetchStop(stop: string, key: string): Promise<TransitDeparture[]> {
  const url = new URL('https://api.golemio.cz/v2/pid/departureboards');
  url.searchParams.append('names[]', stop);
  url.searchParams.set('minutesAfter', '90');
  url.searchParams.set('limit', '40');
  url.searchParams.set('preferredTimezone', 'Europe/Prague');
  const res = await fetch(url, {
    headers: { 'X-Access-Token': key },
    cache: 'no-store',
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`golemio ${res.status}`);
  const json = (await res.json()) as { departures?: GolemioDeparture[] };
  const now = Date.now();
  const out: TransitDeparture[] = [];
  for (const d of json.departures || []) {
    const line = String(d.route?.short_name || '');
    if (!(TRANSIT_LINES as readonly string[]).includes(line)) continue;
    const ts = d.departure_timestamp?.predicted || d.departure_timestamp?.scheduled;
    const at = ts ? new Date(ts) : null;
    if (!at || Number.isNaN(at.getTime())) continue;
    out.push({
      line,
      headsign: String(d.trip?.headsign || ''),
      stop,
      platform: d.stop?.platform_code || null,
      departureAt: at.toISOString(),
      minutes: Math.max(0, Math.round((at.getTime() - now) / 60_000)),
      delayMinutes: d.delay?.is_available ? Number(d.delay.minutes ?? 0) : null,
    });
  }
  return out;
}

export async function getTransitDepartures(): Promise<TransitResult> {
  const key = process.env.GOLEMIO_API_KEY;
  const fetchedAt = new Date().toISOString();
  if (!key) return { status: 'unconfigured', fetchedAt, departures: [] };
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  try {
    const parts = await Promise.allSettled(TRANSIT_STOPS.map((s) => fetchStop(s, key)));
    const ok = parts.filter((p): p is PromiseFulfilledResult<TransitDeparture[]> => p.status === 'fulfilled');
    if (!ok.length) throw new Error('all stops failed');
    const departures = ok.flatMap((p) => p.value).sort((a, b) => a.departureAt.localeCompare(b.departureAt));
    const value: TransitResult = { status: 'ok', fetchedAt, departures };
    cache = { at: Date.now(), value };
    return value;
  } catch {
    if (cache) return cache.value; // poslední známá data lepší než nic
    return { status: 'unavailable', fetchedAt, departures: [] };
  }
}
