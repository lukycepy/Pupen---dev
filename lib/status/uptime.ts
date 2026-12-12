import { getServerSupabase } from '@/lib/supabase-server';

export type UptimeStatus = 'ok' | 'degraded' | 'down';
export type UptimeDay = { date: string; status: UptimeStatus | 'none'; checks: number; okRatio: number; avgLatencyMs: number | null };
export type UptimeSummary = { days: UptimeDay[]; uptimePct: number | null; avgLatencyMs: number | null; lastCheckAt: string | null };

const DB_TIMEOUT_MS = 3000;
/** Odezva nad touto hranicí se počítá jako „omezený provoz“. */
const SLOW_MS = 1500;
const RETENTION_DAYS = 90;

/** Jedna kontrola dostupnosti (stejný lehký dotaz jako /api/health) a zápis do uptime_checks. */
export async function recordUptimeCheck(source = 'cron') {
  const sb = getServerSupabase();
  const start = Date.now();
  let status: UptimeStatus = 'ok';
  let latency: number | null = null;
  try {
    const { error } = await sb
      .from('site_public_config')
      .select('id', { head: true, count: 'planned' })
      .limit(1)
      .abortSignal(AbortSignal.timeout(DB_TIMEOUT_MS));
    latency = Date.now() - start;
    if (error) status = 'down';
    else if (latency > SLOW_MS) status = 'degraded';
  } catch {
    status = 'down';
    latency = Date.now() - start;
  }
  const ins = await sb.from('uptime_checks').insert({ status, latency_ms: latency, source: source.slice(0, 40) });
  if (ins.error) throw ins.error;
  // Retence: starší záznamy průběžně mažeme (levné díky indexu na checked_at).
  await sb.from('uptime_checks').delete().lt('checked_at', new Date(Date.now() - RETENTION_DAYS * 86_400_000).toISOString());
  return { status, latencyMs: latency };
}

const pragueDay = (iso: string) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Europe/Prague' });

/** Agregace za posledních N dní po dnech (Europe/Prague). Den bez dat = 'none'. */
export async function getUptimeSummary(days = 30): Promise<UptimeSummary> {
  const sb = getServerSupabase();
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const r = await sb
    .from('uptime_checks')
    .select('checked_at, status, latency_ms')
    .gte('checked_at', since)
    .order('checked_at', { ascending: true })
    .limit(20000);
  if (r.error) throw r.error;
  const rows = (r.data || []) as { checked_at: string; status: UptimeStatus; latency_ms: number | null }[];

  const byDay = new Map<string, typeof rows>();
  for (const row of rows) {
    const d = pragueDay(row.checked_at);
    const list = byDay.get(d) || [];
    list.push(row);
    byDay.set(d, list);
  }

  const out: UptimeDay[] = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const date = pragueDay(new Date(Date.now() - i * 86_400_000).toISOString());
    const list = byDay.get(date) || [];
    if (!list.length) {
      out.push({ date, status: 'none', checks: 0, okRatio: 0, avgLatencyMs: null });
      continue;
    }
    const ok = list.filter((x) => x.status === 'ok').length;
    const down = list.filter((x) => x.status === 'down').length;
    const lat = list.map((x) => x.latency_ms).filter((x): x is number => typeof x === 'number');
    const ratio = ok / list.length;
    // Červená: víc než 5 % výpadků; žlutá: jakýkoli výpadek nebo pomalé odezvy.
    const status: UptimeStatus = down / list.length > 0.05 ? 'down' : ratio < 1 ? 'degraded' : 'ok';
    out.push({ date, status, checks: list.length, okRatio: ratio, avgLatencyMs: lat.length ? Math.round(lat.reduce((a, b) => a + b, 0) / lat.length) : null });
  }

  const lat = rows.map((x) => x.latency_ms).filter((x): x is number => typeof x === 'number');
  return {
    days: out,
    uptimePct: rows.length ? Math.round((rows.filter((x) => x.status !== 'down').length / rows.length) * 10000) / 100 : null,
    avgLatencyMs: lat.length ? Math.round(lat.reduce((a, b) => a + b, 0) / lat.length) : null,
    lastCheckAt: rows.length ? rows[rows.length - 1].checked_at : null,
  };
}
