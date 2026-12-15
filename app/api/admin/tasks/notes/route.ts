import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { getServerSupabase } from '@/lib/supabase-server';
import { NOTE_COLUMNS } from '@/lib/tasks';
import { noteSchema } from '../schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Sdílený zápisník výboru (ADM-048). */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'tasks', 'view');
    const { data, error } = await getServerSupabase().from('task_notes').select(NOTE_COLUMNS).order('is_pinned', { ascending: false }).order('updated_at', { ascending: false }).limit(300);
    if (error) throw error;
    return NextResponse.json({ items: data ?? [] }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/tasks/notes');
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'tasks', 'edit');
    const parsed = noteSchema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const { base_updated_at: _base, ...fields } = parsed.data;
    void _base;
    const { data, error } = await getServerSupabase().from('task_notes').insert({ ...fields, updated_by: ctx.user.id }).select(NOTE_COLUMNS).single();
    if (error) throw error;
    await logAdminAction(ctx, { action: 'task_note.created', targetType: 'task_note', targetId: data.id as string, newValue: { title: fields.title } });
    return NextResponse.json({ item: data }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/tasks/notes');
  }
}
