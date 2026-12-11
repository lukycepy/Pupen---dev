import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabase-server';
import { isUuid } from '@/lib/http/route-error';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Anonymní počítadlo kliknutí na odkaz z /ig. */
export async function POST(req: Request) {
  try {
    const b = (await req.json().catch(() => ({}))) as { id?: string };
    if (b.id && isUuid(b.id)) await getServerSupabase().rpc('ig_link_click', { p_id: b.id });
  } catch {
    /* počítadlo nesmí blokovat navigaci */
  }
  return NextResponse.json({ ok: true });
}
