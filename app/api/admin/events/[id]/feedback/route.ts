import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireModulePermission } from '@/lib/auth';
import { uuidSchema } from '@/lib/admin-content-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Výsledky dotazníku po akci (EVT-031): průměr, doporučení a komentáře bez vazby na jméno. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireModulePermission(req, 'events', 'view');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const { data, error } = await getServerSupabase().from('event_feedback').select('rating, would_recommend, comment, created_at').eq('event_id', id).order('created_at', { ascending: false }).limit(1000);
    if (error) throw error;
    const rows = data ?? [];
    const count = rows.length;
    const average = count ? Math.round((rows.reduce((s, r) => s + Number(r.rating), 0) / count) * 10) / 10 : null;
    const asked = rows.filter((r) => r.would_recommend !== null);
    const recommend = asked.length ? Math.round((asked.filter((r) => r.would_recommend).length / asked.length) * 100) : null;
    const comments = rows.filter((r) => (r.comment as string).trim()).map((r) => ({ rating: Number(r.rating), comment: r.comment as string, created_at: r.created_at as string }));
    return NextResponse.json({ count, average, recommend, comments }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/events/[id]/feedback');
  }
}
