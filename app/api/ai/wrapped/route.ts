import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireUser } from '@/lib/auth';
import { uuidSchema } from '@/lib/admin-content-server';
import { AiError, createJob, killed, llmConfigured, loadAiConfig } from '@/lib/ai-server';
import type { SiteModule } from '@/lib/content';
import { getModuleAccess } from '@/lib/public-content';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const on = async () => (await getModuleAccess('ai' as SiteModule)) === 'ok' && !killed() && llmConfigured() && (await loadAiConfig()).enabled;

/** „Pupen Wrapped“ (AI-058): vlastní čísla za poslední rok a krátký komentář od lokálního modelu. */
export async function GET(req: Request) {
  try {
    const ctx = await requireUser(req);
    if (!(await on())) return NextResponse.json({ enabled: false }, { headers: NO_STORE_HEADERS });
    const id = new URL(req.url).searchParams.get('job');
    if (id) {
      if (!uuidSchema.safeParse(id).success) return jsonError('invalid', 400);
      const { data } = await getServerSupabase().from('ai_jobs').select('status, output').eq('id', id).eq('user_id', ctx.user.id).maybeSingle();
      return data ? NextResponse.json(data, { headers: NO_STORE_HEADERS }) : jsonError('not_found', 404);
    }
    const db = getServerSupabase();
    const since = new Date(Date.now() - 365 * 86_400_000).toISOString();
    const [events, hours] = await Promise.all([
      db.from('event_registrations').select('id', { count: 'exact', head: true }).eq('user_id', ctx.user.id).not('checked_in_at', 'is', null).gte('checked_in_at', since),
      db.from('member_hours').select('hours').eq('user_id', ctx.user.id).eq('approved', true).gte('worked_on', since.slice(0, 10)),
    ]);
    return NextResponse.json({ enabled: true, events: events.count ?? 0, hours: (hours.data ?? []).reduce((s, h) => s + Number(h.hours), 0) }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'ai/wrapped');
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireUser(req);
    if (!(await on())) return jsonError('not_found', 404);
    if (!rateLimit(`wrapped:${ctx.user.id}`, 3, 3_600_000).ok) return jsonError('rate_limited', 429);
    const stats = (await (await GET(req)).json()) as { events: number; hours: number };
    // Model dostane jen čísla, žádné jméno.
    const id = await createJob({ feature: 'wrapped', userId: ctx.user.id, input: `Za poslední rok: ${stats.events} navštívených akcí, ${stats.hours} dobrovolnických hodin.` });
    return NextResponse.json({ id }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    if (error instanceof AiError) return jsonError(error.code, 429);
    return authErrorResponse(error, 'ai/wrapped');
  }
}
