import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, requireModulePermission } from '@/lib/auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { displayName } from '@/lib/real-name';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Možní zodpovědní za partnera: aktivní účty s rolí moderator / admin / superadmin (jen jméno, bez e-mailu). */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'partners', 'view');
    const { data, error } = await getServerSupabase()
      .from('profiles')
      .select('id, full_name, username')
      .eq('is_active', true)
      .in('role', ['moderator', 'admin', 'superadmin'])
      .order('full_name')
      .limit(300);
    if (error) throw error;
    return NextResponse.json({ items: (data ?? []).map((p) => ({ id: p.id, name: displayName(p) })) }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/partners/assignees');
  }
}
