import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireUser } from '@/lib/auth';
import { uuidSchema } from '@/lib/admin-content-server';
import { assertInventory, storeInventoryPhoto } from '@/lib/inventory-server';
import { ModuleHidden } from '@/lib/members-server';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MEMBER_KINDS = ['shortage', 'cleaning', 'key_handover'];

/**
 * Hlášení z klubovny: závada (INV-010, i od půjčujícího), „došlo kafe“ (INV-033), úklid po akci s fotkou
 * (INV-031) a převzetí klíče (INV-019). Kromě závady na vlastní výpůjčce jen pro členy.
 */
export async function POST(req: Request) {
  try {
    const ctx = await requireUser(req);
    const { isMember } = await assertInventory(ctx);
    if (!rateLimit(`inventory-report:${ctx.user.id}`, 15, 60 * 60_000).ok) return jsonError('rate_limited', 429);
    if (Number(req.headers.get('content-length') || 0) > 6_000_000) return jsonError('file_too_large', 413);
    const form = await req.formData().catch(() => null);
    const kind = String(form?.get('kind') ?? '');
    const text = String(form?.get('text') ?? '').trim().slice(0, 1000);
    const itemId = String(form?.get('item_id') ?? '') || null;
    if (!form || !['fault', ...MEMBER_KINDS].includes(kind) || (itemId && !uuidSchema.safeParse(itemId).success)) return jsonError('invalid_input', 400);
    const supabase = getServerSupabase();
    if (!isMember) {
      if (kind !== 'fault' || !itemId) return jsonError('not_member', 403);
      const { data, error } = await supabase.from('inv_loan_items').select('loan_id, inv_loans!inner(user_id)').eq('item_id', itemId).eq('inv_loans.user_id', ctx.user.id).limit(1);
      if (error) throw error;
      if (!data?.length) return jsonError('not_member', 403);
    }
    if (kind === 'key_handover') {
      if (!itemId) return jsonError('invalid_input', 400);
      const { data, error } = await supabase.from('inv_items').update({ holder_id: ctx.user.id }).eq('id', itemId).eq('category', 'key').select('id');
      if (error) throw error;
      if (!data?.length) return jsonError('not_found', 404);
    } else if (!text && kind !== 'cleaning') return jsonError('invalid_input', 400);

    let photo: string | null = null;
    const file = form.get('photo');
    if (file instanceof File && file.size > 0) {
      try {
        photo = await storeInventoryPhoto(file, `log/${randomUUID()}.webp`);
      } catch {
        return jsonError('invalid_input', 415);
      }
    }
    const { error } = await supabase.from('inv_log').insert({ item_id: itemId, kind, text, photo_path: photo, actor_id: ctx.user.id });
    if (error) throw error;
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    if (error instanceof ModuleHidden) return jsonError('not_found', 404);
    return authErrorResponse(error, 'inventory/report');
  }
}
