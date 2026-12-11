import { getServerSupabase } from '@/lib/supabase-server';
import { isPragueWeekend, pragueToday } from '@/lib/canteen/prague';
import { normalizeDishes, type CanteenDish, type CanteenVenue } from '@/lib/canteen/types';

export const MAX_REQUESTS_PER_RUN = 10;
const REQUEST_DELAY_MS = 3000;
const USER_AGENT = 'PupenWeb/1.0 (+https://pupen.org)';
const PAUSE_HOURS = 72;

export type FoodCzuResult = {
  skipped?: string;
  requests: number;
  synced: string[];
  paused?: boolean;
  error?: string;
};

class FatalHttp extends Error {}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Převod odpovědi `/restaurants/{id}/daily-menu` na strukturovaná fakta pro daný den. */
export function parseFoodCzuDaily(json: unknown, date: string): CanteenDish[] {
  const root = (json && typeof json === 'object' ? json : {}) as {
    data?: Array<{ date?: string; menu?: { data?: Array<Record<string, unknown>> } }>;
    includes?: { foodTypes?: Array<{ id?: unknown; name?: unknown }> };
  };
  const day = (root.data || []).find((d) => String(d?.date || '').slice(0, 10) === date);
  const types = new Map((root.includes?.foodTypes || []).map((t) => [String(t.id), String(t.name || '')]));
  return normalizeDishes(
    (day?.menu?.data || []).map((it) => ({
      category: types.get(String(it.typeId)) || 'Hlavní jídlo',
      name: it.name,
      allergens: Array.isArray(it.allergens) ? it.allergens.join(',') : it.allergens,
      price_regular: it.price,
      price_student: it.studentPrice,
    })),
  );
}

/**
 * Část A – food.czu.cz. Vrstvy ochrany jsou řazeny tak, aby předčasné konce stály 0 HTTP dotazů.
 * Přihlašovací klíč API není součástí repozitáře: FOOD_CZU_API_KEY (+ volitelně FOOD_CZU_API_BASE).
 */
export async function runFoodCzuSync(): Promise<FoodCzuResult> {
  const sb = getServerSupabase();
  const out: FoodCzuResult = { requests: 0, synced: [] };

  // 1) přepínač a pauza
  const st = await sb.from('canteen_sync_state').select('*').eq('id', 1).maybeSingle();
  if (st.error || !st.data) return { ...out, skipped: 'NO_STATE' };
  if (!st.data.food_czu_enabled) return { ...out, skipped: 'DISABLED' };
  if (st.data.paused_until && new Date(st.data.paused_until).getTime() > Date.now()) return { ...out, skipped: 'PAUSED' };

  // 2) víkend
  if (isPragueWeekend()) return { ...out, skipped: 'WEEKEND' };

  // 3) jen schválené aktivní provozovny
  const vr = await sb
    .from('canteen_venues')
    .select('*')
    .eq('source_type', 'food_czu')
    .eq('is_active', true)
    .eq('consent_status', 'approved')
    .order('sort_order');
  const venues = ((vr.data || []) as CanteenVenue[]).filter((v) => String(v.external_id || '').trim());
  if (vr.error || !venues.length) return { ...out, skipped: 'NO_APPROVED_VENUES' };

  const apiKey = String(process.env.FOOD_CZU_API_KEY || '').trim();
  const base = String(process.env.FOOD_CZU_API_BASE || 'https://api.t2p.oikt.czu.cz/v1').replace(/\/+$/, '');
  if (!apiKey) return { ...out, skipped: 'NO_API_KEY' };

  // 4) pre-flight DB zámek
  const today = pragueToday();
  await sb.from('canteen_sync_runs').upsert({ run_date: today }, { onConflict: 'run_date', ignoreDuplicates: true });
  const runRes = await sb.from('canteen_sync_runs').select('*').eq('run_date', today).single();
  if (runRes.error) return { ...out, skipped: 'NO_RUN_ROW' };
  const run = runRes.data as { attempts: number; http_requests_count: number; synced_venue_ids: string[] };
  const done = new Set<string>(run.synced_venue_ids || []);
  const todo = venues.filter((v) => !done.has(v.id));
  if (!todo.length) return { ...out, skipped: 'ALL_SYNCED' };
  if (run.attempts >= 2) return { ...out, skipped: 'MAX_ATTEMPTS' };
  const lock = await sb
    .from('canteen_sync_runs')
    .update({ attempts: run.attempts + 1, updated_at: new Date().toISOString() })
    .eq('run_date', today)
    .eq('attempts', run.attempts)
    .select('run_date');
  if (lock.error || !lock.data?.length) return { ...out, skipped: 'LOCK_LOST' };

  // 5) hlídaný fetch
  let requests = 0;
  const guardedFetch = async (url: string) => {
    if (requests >= MAX_REQUESTS_PER_RUN) throw new FatalHttp('MAX_REQUESTS_PER_RUN');
    if (requests > 0) await sleep(REQUEST_DELAY_MS);
    requests += 1;
    let res: Response;
    try {
      res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(10_000),
        cache: 'no-store',
      });
    } catch (e) {
      throw new FatalHttp(`NETWORK:${e instanceof Error ? e.name : 'error'}`);
    }
    if (res.status === 403 || res.status === 429 || res.status >= 500) throw new FatalHttp(`HTTP_${res.status}`);
    return res;
  };

  const synced = [...done];
  let lastError: string | null = null;
  try {
    for (const v of todo) {
      const url = `${base}/restaurants/${encodeURIComponent(String(v.external_id).trim())}/daily-menu?from=${today}&to=${today}`;
      const res = await guardedFetch(url);
      if (!res.ok) {
        lastError = `${v.name}: HTTP_${res.status}`;
        continue;
      }
      const dishes = parseFoodCzuDaily(await res.json().catch(() => null), today);
      if (!dishes.length) continue; // menu ještě není zveřejněno – druhý pokus později
      const now = new Date().toISOString();
      const up = await sb.from('canteen_menu_cache').upsert(
        {
          menu_date: today,
          venue: v.name,
          venue_id: v.id,
          items: dishes,
          source: 'food_czu',
          source_label: `${v.operator_name || v.name} (food.czu.cz)`,
          fetched_at: now,
          updated_at: now,
        },
        { onConflict: 'menu_date,venue' },
      );
      if (up.error) {
        lastError = `${v.name}: DB`;
        continue;
      }
      synced.push(v.id);
      out.synced.push(v.id);
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'ERROR';
    lastError = msg;
    out.error = msg;
    if (!(e instanceof FatalHttp && msg === 'MAX_REQUESTS_PER_RUN')) {
      out.paused = true;
      await sb
        .from('canteen_sync_state')
        .update({ paused_until: new Date(Date.now() + PAUSE_HOURS * 3600_000).toISOString(), last_error: msg, updated_at: new Date().toISOString() })
        .eq('id', 1);
    }
  } finally {
    out.requests = requests;
    await sb
      .from('canteen_sync_runs')
      .update({ http_requests_count: run.http_requests_count + requests, synced_venue_ids: synced, updated_at: new Date().toISOString() })
      .eq('run_date', today);
  }

  if (!out.paused) {
    await sb
      .from('canteen_sync_state')
      .update({ last_error: lastError, ...(out.synced.length ? { last_synced_at: new Date().toISOString() } : {}), updated_at: new Date().toISOString() })
      .eq('id', 1);
  }
  return out;
}
