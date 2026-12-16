import { authErrorResponse, jsonError, requireModulePermission } from '@/lib/auth';
import { uuidSchema } from '@/lib/admin-content-server';
import { renderOg } from '@/lib/og';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** „Save the date“ grafika k akci (COM-041). */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'newsletter', 'view');
    const id = new URL(req.url).searchParams.get('event') ?? '';
    if (!uuidSchema.safeParse(id).success) return jsonError('invalid_input', 400);
    const { data } = await getServerSupabase().from('events').select('title_cs, starts_at').eq('id', id).maybeSingle();
    if (!data) return jsonError('not_found', 404);
    const date = new Date(data.starts_at as string).toLocaleDateString('cs-CZ', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Prague' });
    return renderOg({ badge: 'Save the date', title: data.title_cs as string, footer: date });
  } catch (error) {
    return authErrorResponse(error, 'admin/pr/graphic');
  }
}
