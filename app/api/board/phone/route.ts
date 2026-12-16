import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireUser } from '@/lib/auth';
import { boardOn } from '@/lib/board-server';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Linka (VOT-013): hledání v telefonním seznamu, jen pro přihlášené. */
export async function GET(req: Request) {
  try {
    const ctx = await requireUser(req);
    if (!(await boardOn())) return jsonError('not_found', 404);
    // Znaky se zvláštním významem ve filtru PostgREST se vypouštějí.
    const q = (new URL(req.url).searchParams.get('q') ?? '').replace(/[%_,()"\\*]/g, ' ').trim().slice(0, 60);
    if (q.length < 2) return NextResponse.json({ contacts: [] }, { headers: NO_STORE_HEADERS });
    if (!rateLimit(`phone:${ctx.user.id}`, 120, 600_000).ok) return jsonError('rate_limited', 429);
    const { data, error } = await getServerSupabase()
      .from('phone_contacts')
      .select('id, name, department, room, extension, phone, email')
      .or(['name', 'department', 'room', 'extension', 'phone'].map((c) => `${c}.ilike.%${q}%`).join(','))
      .order('name')
      .limit(50);
    if (error) throw error;
    return NextResponse.json({ contacts: data }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'board/phone');
  }
}
