import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabase-server';
import { isUuid } from '@/lib/http/route-error';
import { getClientIp, rateLimit } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Anonymní počítadlo kliknutí na odkaz z /ig. */
export async function POST(req: Request) {
  try {
    const b = (await req.json().catch(() => ({}))) as { id?: string };
    if (b.id && isUuid(b.id)) {
      // Jedno započtení na IP a odkaz za 10 minut, nanejvýš 60 kliků z IP za 10 minut – chrání statistiku před nafukováním.
      const ip = getClientIp(req) || 'unknown';
      const perLink = await rateLimit({ bucket: 'ig_click_link', key: `${ip}:${b.id}`, windowMs: 10 * 60_000, max: 1 });
      const perIp = perLink.ok ? await rateLimit({ bucket: 'ig_click_ip', key: ip, windowMs: 10 * 60_000, max: 60 }) : perLink;
      if (perLink.ok && perIp.ok) await getServerSupabase().rpc('ig_link_click', { p_id: b.id });
    }
  } catch {
    /* počítadlo nesmí blokovat navigaci */
  }
  return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
}
