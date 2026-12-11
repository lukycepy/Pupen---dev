import { NextResponse } from 'next/server';
import { requireMember, hasModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { routeError } from '@/lib/http/route-error';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Dokumenty pro členy: public + members; výborové jen pro správce archivu. */
export async function GET(req: Request) {
  try {
    const { profile } = await requireMember(req);
    const board = hasModulePermission(profile as unknown as Record<string, unknown>, 'archive_docs', 'view');
    const r = await getServerSupabase().from('archive_documents').select('*').in('visibility', board ? ['public', 'members', 'board'] : ['public', 'members']).order('year', { ascending: false }).order('title').limit(1000);
    if (r.error) throw r.error;
    return NextResponse.json({ ok: true, documents: r.data || [] });
  } catch (e) {
    return routeError(e);
  }
}
