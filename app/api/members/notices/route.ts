import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireUser } from '@/lib/auth';
import type { SiteModule } from '@/lib/content';
import { loadMemberProfile } from '@/lib/members-server';
import { getModuleAccess } from '@/lib/public-content';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Interní oznámení pro členy: všem členům, nebo jen mému týmu (COM-032). */
export async function GET(req: Request) {
  try {
    const ctx = await requireUser(req);
    if ((await getModuleAccess('newsletter' as SiteModule)) !== 'ok') return jsonError('not_found', 404);
    const db = getServerSupabase();
    const member = (await loadMemberProfile(ctx.user.id)).is_member;
    const teams = await db.from('pr_team_members').select('team').eq('user_id', ctx.user.id);
    const mine = new Set((teams.data ?? []).map((t) => t.team as string));
    const { data, error } = await db.from('member_notices').select('id, title, body, team, created_at').order('created_at', { ascending: false }).limit(50);
    if (error) throw error;
    return NextResponse.json({ items: data.filter((n) => (n.team ? mine.has(n.team as string) : member)), webmail: member ? (process.env.MAIL_WEBMAIL_URL ?? '') : '' }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'members/notices');
  }
}
