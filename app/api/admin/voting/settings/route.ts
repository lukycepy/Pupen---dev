import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { writeAdminAudit } from '@/lib/admin-audit';
import { getVoteSettings } from '@/lib/voting/votes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** PUT – přepínač „Povolit plné moci (valná hromada)“, globální lhůta (hodiny před začátkem) a strop zastoupených. */
export async function PUT(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireModulePermission(req, 'voting', 'edit');
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const deadline = Math.round(Number(body.proxy_deadline_hours));
    const max = Math.round(Number(body.max_proxies_per_holder));
    if (!Number.isFinite(deadline) || deadline < 0 || deadline > 720) return NextResponse.json({ error: 'DEADLINE_INVALID' }, { status: 400 });
    if (!Number.isFinite(max) || max < 0 || max > 50) return NextResponse.json({ error: 'MAX_INVALID' }, { status: 400 });
    const supabase = getServerSupabase();
    const before = await getVoteSettings(supabase);
    const proxiesEnabled = body.proxies_enabled === true;
    const up = await supabase
      .from('formal_vote_settings')
      .upsert({ id: 1, proxy_deadline_hours: deadline, max_proxies_per_holder: max, proxies_enabled: proxiesEnabled, updated_at: new Date().toISOString(), updated_by_email: user.email || null })
      .select('proxy_deadline_hours, max_proxies_per_holder, proxies_enabled')
      .single();
    if (up.error) throw up.error;
    await supabase.from('formal_vote_audit').insert([{ vote_id: null, actor_id: user.id, actor_email: user.email, action: 'settings_updated', details: { before, after: up.data } }]);
    await writeAdminAudit({ adminEmail: user.email, action: 'FORMAL_VOTE_SETTINGS', details: { before, after: up.data } });
    return NextResponse.json({ ok: true, settings: up.data });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Error';
    return NextResponse.json({ error: message }, { status: message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 500 });
  }
}
