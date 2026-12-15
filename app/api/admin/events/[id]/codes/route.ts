import { randomInt } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { CODE_RE } from '@/lib/registrations';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };
const COLUMNS = 'id, event_id, code, kind, value, max_uses, expires_at, note, is_active, created_at';
const MAX_CODES = 200;
/** Bez nejednoznačných znaků (0/O, 1/I). */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateCode(): string {
  return Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
}

/** Slevové a zvací kódy akce (EVT-019) včetně počtu použití. */
export async function GET(req: Request, { params }: Params) {
  try {
    await requireModulePermission(req, 'events', 'view');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const supabase = getServerSupabase();
    const [codes, uses] = await Promise.all([
      supabase.from('event_codes').select(COLUMNS).eq('event_id', id).order('created_at', { ascending: false }).limit(MAX_CODES),
      supabase.from('event_registrations').select('code_id').eq('event_id', id).neq('status', 'cancelled').not('code_id', 'is', null).limit(10000),
    ]);
    if (codes.error) throw codes.error;
    if (uses.error) throw uses.error;
    const used = new Map<string, number>();
    for (const r of uses.data ?? []) used.set(r.code_id as string, (used.get(r.code_id as string) ?? 0) + 1);
    const items = (codes.data ?? []).map((c) => ({ ...c, value: Number(c.value), used: used.get(c.id as string) ?? 0 }));
    return NextResponse.json({ items }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/events/[id]/codes');
  }
}

const PostBody = z
  .object({
    code: z.string().trim().toUpperCase().regex(CODE_RE).optional(),
    kind: z.enum(['percent', 'fixed', 'free']),
    value: z.number().min(0).max(100000).multipleOf(0.01).default(0),
    max_uses: z.number().int().min(1).max(100000).nullable().default(null),
    expires_at: z.string().datetime({ offset: true }).nullable().default(null),
    note: z.string().trim().max(200).default(''),
  })
  .strict()
  .refine((b) => b.kind !== 'percent' || (b.value >= 1 && b.value <= 100))
  .refine((b) => b.kind !== 'fixed' || b.value > 0);

export async function POST(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'events', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const parsed = PostBody.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const supabase = getServerSupabase();
    const { count, error: countError } = await supabase.from('event_codes').select('id', { count: 'exact', head: true }).eq('event_id', id);
    if (countError) throw countError;
    if ((count ?? 0) >= MAX_CODES) return jsonError('limit_reached', 409);
    const b = parsed.data;
    const { data, error } = await supabase
      .from('event_codes')
      .insert({ event_id: id, code: b.code ?? generateCode(), kind: b.kind, value: b.kind === 'free' ? 0 : b.value, max_uses: b.max_uses, expires_at: b.expires_at, note: b.note, created_by: ctx.user.id })
      .select(COLUMNS)
      .single();
    if (error) {
      if (error.code === '23505') return jsonError('duplicate', 409);
      if (error.code === '23503') return jsonError('not_found', 404);
      throw error;
    }
    await logAdminAction(ctx, { action: 'event_code.created', targetType: 'event', targetId: id, newValue: { code: data.code, kind: b.kind, value: b.value, max_uses: b.max_uses } });
    return NextResponse.json({ item: { ...data, value: Number(data.value), used: 0 } }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/events/[id]/codes');
  }
}
