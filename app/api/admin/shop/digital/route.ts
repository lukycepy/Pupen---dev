import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { uuidSchema } from '@/lib/admin-content-server';
import { DIGITAL_BUCKET } from '@/lib/shop-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Soubor digitálního produktu (PDF, EPUB, ZIP) do privátního bucketu. */
export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'shop', 'edit');
    if (Number(req.headers.get('content-length') || 0) > 26_000_000) return jsonError('file_too_large', 413);
    const form = await req.formData().catch(() => null);
    const id = String(form?.get('product_id') ?? '');
    const file = form?.get('file');
    if (!uuidSchema.safeParse(id).success || !(file instanceof File)) return jsonError('invalid_input', 400);
    const ext = file.name.toLowerCase().match(/\.(pdf|epub|zip)$/)?.[1];
    if (!ext) return jsonError('invalid_input', 415);
    const db = getServerSupabase();
    const path = `${id}/${randomUUID()}.${ext}`;
    const upload = await db.storage.from(DIGITAL_BUCKET).upload(path, Buffer.from(await file.arrayBuffer()), { contentType: 'application/octet-stream' });
    if (upload.error) throw upload.error;
    const { error } = await db.from('shop_products').update({ digital_path: path }).eq('id', id).eq('category', 'digital');
    if (error) throw error;
    await logAdminAction(ctx, { action: 'shop.digital_uploaded', targetType: 'shop_product', targetId: id, newValue: { path } });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/shop/digital');
  }
}
