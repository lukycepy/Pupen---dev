import { NextResponse } from 'next/server';
import { requireCronRequest } from '@/lib/cron-auth';
import { runFoodCzuSync } from '@/lib/canteen/food-czu';
import { runMenickaEmailSync } from '@/lib/canteen/menicka-email';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 90;

/** Cron (1× až 2× denně ve všední den ráno). Vše je ve výchozím stavu vypnuté přepínači v `canteen_sync_state`. */
export async function GET(req: Request) {
  if (!(await requireCronRequest(req))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const foodCzu = await runFoodCzuSync().catch((e) => ({ requests: 0, synced: [], error: e instanceof Error ? e.message : 'ERROR' }));
  const menicka = await runMenickaEmailSync().catch((e) => ({ scanned: 0, matched: 0, synced: [], error: e instanceof Error ? e.message : 'ERROR' }));
  return NextResponse.json({ ok: true, foodCzu, menicka });
}

export const POST = GET;
