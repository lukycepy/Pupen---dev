import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { uuidSchema } from '@/lib/admin-content-server';
import { signPhoto, storeInventoryPhoto } from '@/lib/inventory-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Podepsaný odkaz na fotku z privátního bucketu (60–120 s). */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'inventory', 'view');
    const path = new URL(req.url).searchParams.get('path') ?? '';
    if (!/^(log|loan)\/[a-z0-9/_-]+\.webp$/i.test(path)) return jsonError('invalid_input', 400);
    const url = await signPhoto(path);
    return url ? NextResponse.json({ url }, { headers: NO_STORE_HEADERS }) : jsonError('not_found', 404);
  } catch (error) {
    return authErrorResponse(error, 'admin/inventory/photo');
  }
}

/** Fotka stavu věci při předání (out) nebo vrácení (in), INV-009. */
export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'inventory', 'edit');
    if (Number(req.headers.get('content-length') || 0) > 11_000_000) return jsonError('file_too_large', 413);
    const form = await req.formData().catch(() => null);
    const loan = String(form?.get('loan_id') ?? '');
    const item = String(form?.get('item_id') ?? '');
    const phase = String(form?.get('phase') ?? '');
    const file = form?.get('photo');
    if (!uuidSchema.safeParse(loan).success || !uuidSchema.safeParse(item).success || !['out', 'in'].includes(phase) || !(file instanceof File)) return jsonError('invalid_input', 400);
    let path: string;
    try {
      path = await storeInventoryPhoto(file, `loan/${loan}/${item}-${phase}.webp`);
    } catch {
      return jsonError('invalid_input', 415);
    }
    const { error } = await getServerSupabase().from('inv_loan_items').update({ [`photo_${phase}`]: path }).eq('loan_id', loan).eq('item_id', item);
    if (error) throw error;
    await logAdminAction(ctx, { action: 'inventory.photo_uploaded', targetType: 'inv_loan', targetId: loan, newValue: { item, phase, path } });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/inventory/photo');
  }
}
