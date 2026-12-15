import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

/** Detail člena pro vedení: poznámka (MEM-053), historie funkcí (MEM-038) a souhlasy (MEM-054). Oprávnění members 'view'. */
export async function GET(req: Request, { params }: Params) {
  try {
    await requireModulePermission(req, 'members', 'view');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const supabase = getServerSupabase();
    const [note, history, consents] = await Promise.all([
      supabase.from('member_admin_notes').select('note, updated_at').eq('profile_id', id).maybeSingle(),
      supabase.from('member_position_history').select('id, position, start_date, end_date').eq('profile_id', id).order('start_date', { ascending: false }).limit(100),
      supabase.from('user_consents').select('document_type, document_version, accepted_at, metadata').eq('user_id', id).in('document_type', ['bylaws', 'privacy_policy']).order('accepted_at', { ascending: false }).limit(50),
    ]);
    if (note.error) throw note.error;
    if (history.error) throw history.error;
    if (consents.error) throw consents.error;
    return NextResponse.json(
      {
        note: note.data?.note ?? '',
        noteUpdatedAt: note.data?.updated_at ?? null,
        history: history.data ?? [],
        // IP se v odpovědi nevrací, jen otisk pro důkaz (MEM-054).
        consents: (consents.data ?? []).map((c) => ({ document_type: c.document_type, document_version: c.document_version, accepted_at: c.accepted_at })),
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return authErrorResponse(error, 'admin/members/[id]/details');
  }
}

const NoteBody = z.object({ note: z.string().max(4000) }).strict();

/** Uložení poznámky vedení (MEM-053); člen ji nikdy nevidí (tabulka bez politik). Do auditu jde jen délka. */
export async function PATCH(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'members', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const parsed = NoteBody.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const supabase = getServerSupabase();
    const { data: profile, error: profileError } = await supabase.from('profiles').select('id').eq('id', id).maybeSingle();
    if (profileError) throw profileError;
    if (!profile) return jsonError('not_found', 404);
    const note = parsed.data.note.trim();
    const { error } = note
      ? await supabase.from('member_admin_notes').upsert({ profile_id: id, note, updated_by: ctx.user.id, updated_at: new Date().toISOString() }, { onConflict: 'profile_id' })
      : await supabase.from('member_admin_notes').delete().eq('profile_id', id);
    if (error) throw error;
    await logAdminAction(ctx, { action: 'member.note_saved', targetType: 'profile', targetId: id, details: { length: note.length } });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/members/[id]/details');
  }
}
