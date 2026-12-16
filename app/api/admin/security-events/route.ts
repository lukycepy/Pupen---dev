import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, requireModulePermission } from '@/lib/auth';
import type { SecurityEventKind, SecurityEventSummary } from '@/lib/security-events';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Přehled bezpečnostních událostí (SEC-028): počty neúspěšných přihlášení a poslední události, bez identifikace osob. */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'settings', 'view');
    const supabase = getServerSupabase();
    const now = Date.now();
    const iso = (ms: number) => new Date(now - ms).toISOString();
    const head = (kind: SecurityEventKind, since: string) => supabase.from('security_events').select('id', { count: 'exact', head: true }).eq('kind', kind).gte('created_at', since);
    const [d1, d7, a7, recent] = await Promise.all([
      head('login_failed', iso(86_400_000)),
      head('login_failed', iso(7 * 86_400_000)),
      head('login_alert', iso(7 * 86_400_000)),
      supabase.from('security_events').select('id, kind, created_at').order('created_at', { ascending: false }).limit(20),
    ]);
    for (const r of [d1, d7, a7, recent]) if (r.error) throw r.error;
    const summary: SecurityEventSummary = { failed24h: d1.count ?? 0, failed7d: d7.count ?? 0, alerts7d: a7.count ?? 0, recent: (recent.data ?? []) as SecurityEventSummary['recent'] };
    return NextResponse.json(summary, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/security-events');
  }
}
