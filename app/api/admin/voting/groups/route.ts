import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { getServerSupabase } from '@/lib/supabase-server';
import { VOTING_GROUPS } from '@/lib/voting';
import { displayName } from '@/lib/real-name';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Okruhy hlasujících (VOT-006): kdo patří do výboru a týmů. */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'voting', 'view');
    const supabase = getServerSupabase();
    const [members, rows] = await Promise.all([
      supabase.from('profiles').select('id, full_name, username').eq('is_member', true).eq('is_active', true).order('full_name').limit(2000),
      supabase.from('voting_group_members').select('group_key, user_id').limit(20000),
    ]);
    if (members.error) throw members.error;
    if (rows.error) throw rows.error;
    return NextResponse.json(
      {
        members: (members.data ?? []).map((m) => ({ id: m.id as string, name: displayName(m as Parameters<typeof displayName>[0]) })),
        groups: Object.fromEntries(VOTING_GROUPS.map((g) => [g, (rows.data ?? []).filter((r) => r.group_key === g).map((r) => r.user_id as string)])),
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return authErrorResponse(error, 'admin/voting/groups');
  }
}

const Body = z.object({ group: z.enum(VOTING_GROUPS), user_ids: z.array(uuidSchema).max(2000) }).strict();

export async function PUT(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'voting', 'edit');
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const { group } = parsed.data;
    const ids = [...new Set(parsed.data.user_ids)];
    const supabase = getServerSupabase();
    if (ids.length) {
      const { error } = await supabase.from('voting_group_members').upsert(ids.map((user_id) => ({ group_key: group, user_id })), { onConflict: 'group_key,user_id', ignoreDuplicates: true });
      if (error) throw error;
    }
    let remove = supabase.from('voting_group_members').delete().eq('group_key', group);
    if (ids.length) remove = remove.not('user_id', 'in', `(${ids.join(',')})`);
    const { error } = await remove;
    if (error) throw error;
    await logAdminAction(ctx, { action: 'voting_group.updated', targetType: 'voting_group', details: { group, members: ids.length } });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/voting/groups');
  }
}
