import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { POLL_COLUMNS } from '@/lib/polls';
import { isUniqueViolation, saveOptions } from '@/lib/polls-admin-server';
import { getServerSupabase } from '@/lib/supabase-server';
import { pollColumns, pollSchema } from './schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'polls', 'view');
    const { data, error } = await getServerSupabase().from('polls').select(POLL_COLUMNS).order('created_at', { ascending: false }).limit(300);
    if (error) throw error;
    return NextResponse.json({ items: data ?? [] }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/polls');
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'polls', 'edit');
    const parsed = pollSchema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const supabase = getServerSupabase();
    const { data, error } = await supabase.from('polls').insert({ ...pollColumns(parsed.data), created_by: ctx.user.id }).select('id').single();
    if (error) {
      if (isUniqueViolation(error)) return jsonError('slug_taken', 409);
      throw error;
    }
    try {
      await saveOptions(data.id as string, parsed.data.options, false);
    } catch (optionError) {
      await supabase.from('polls').delete().eq('id', data.id);
      throw optionError;
    }
    await logAdminAction(ctx, { action: 'poll.created', targetType: 'poll', targetId: data.id as string, newValue: { slug: parsed.data.slug, status: parsed.data.status, options: parsed.data.options.length } });
    return NextResponse.json({ id: data.id }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/polls');
  }
}
