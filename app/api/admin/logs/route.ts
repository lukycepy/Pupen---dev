import { NextResponse } from 'next/server';
import { requireAdmin, hasModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const NO_STORE = { 'Cache-Control': 'no-store, max-age=0' };

function clampInt(value: unknown, min: number, max: number, def: number) {
  const n = Number(value);
  if (!Number.isFinite(n)) return def;
  return Math.max(min, Math.min(max, Math.trunc(n)));
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Error';
}

export async function GET(req: Request) {
  try {
    const { profile } = await requireAdmin(req);
    const supabase = getServerSupabase();

    // Efektivní profil: profil + dynamické role + superadmin.
    const canView = hasModulePermission(profile, 'logs', 'view');
    if (!canView) return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: NO_STORE });

    const url = new URL(req.url);
    const source = String(url.searchParams.get('source') || 'admin');
    const q = String(url.searchParams.get('q') || '').trim();
    const from = clampInt(url.searchParams.get('from'), 0, 500_000, 0);
    const limit = clampInt(url.searchParams.get('limit'), 1, 500, 100);
    const to = from + limit - 1;

    if (source === 'admin') {
      let query = supabase.from('admin_logs').select('*').order('created_at', { ascending: false }).range(from, to);
      if (q) {
        const v = `%${q.replaceAll('%', '\\%').replaceAll('_', '\\_')}%`;
        query = query.or(`admin_email.ilike.${v},admin_name.ilike.${v},action.ilike.${v},target_id.ilike.${v}`);
      }
      const res = await query;
      if (res.error) throw res.error;
      return NextResponse.json({ source, from, limit, items: res.data || [] }, { headers: NO_STORE });
    }

    if (source === 'error') {
      const level = String(url.searchParams.get('level') || '').trim();
      let query = supabase.from('error_logs').select('*').order('created_at', { ascending: false }).range(from, to);
      if (level) query = query.eq('level', level);
      if (q) {
        const v = `%${q.replaceAll('%', '\\%').replaceAll('_', '\\_')}%`;
        query = query.or(`message.ilike.${v},stack.ilike.${v},url.ilike.${v},user_agent.ilike.${v}`);
      }
      const res = await query;
      if (res.error) throw res.error;
      return NextResponse.json({ source, from, limit, items: res.data || [] }, { headers: NO_STORE });
    }

    if (source === 'server') {
      const level = String(url.searchParams.get('level') || '').trim();
      const category = String(url.searchParams.get('category') || '').trim();
      const userId = String(url.searchParams.get('userId') || '').trim();

      let query = supabase.from('server_logs').select('*').order('created_at', { ascending: false }).range(from, to);
      if (level) query = query.eq('level', level);
      if (category) query = query.eq('category', category);
      if (userId) query = query.eq('user_id', userId);
      if (q) {
        const v = `%${q.replaceAll('%', '\\%').replaceAll('_', '\\_')}%`;
        query = query.or(`message.ilike.${v},category.ilike.${v},request_id.ilike.${v},url.ilike.${v}`);
      }
      const res = await query;
      if (res.error) throw res.error;
      return NextResponse.json({ source, from, limit, items: res.data || [] }, { headers: NO_STORE });
    }

    return NextResponse.json({ error: 'Invalid source' }, { status: 400, headers: NO_STORE });
  } catch (error: unknown) {
    const message = getErrorMessage(error);
    const status = message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 500;
    return NextResponse.json({ error: message }, { status, headers: NO_STORE });
  }
}
