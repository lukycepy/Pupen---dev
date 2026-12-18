import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { uuidSchema } from '@/lib/admin-content-server';
import { FIN_BUCKET, storeDocument } from '@/lib/finance-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PATH = /^(tx|invoice|claim)\/[a-z0-9-]+\.(pdf|webp)$/;

/** Podepsaný odkaz na doklad (60 s). */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'finance', 'view');
    const path = new URL(req.url).searchParams.get('path') ?? '';
    if (!PATH.test(path)) return jsonError('invalid_input', 400);
    const { data, error } = await getServerSupabase().storage.from(FIN_BUCKET).createSignedUrl(path, 60);
    if (error) return jsonError('not_found', 404);
    return NextResponse.json({ url: data.signedUrl }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/finance/upload');
  }
}

/** Další příloha k transakci nebo faktuře (FIN-046). */
export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'finance', 'edit');
    if (Number(req.headers.get('content-length') || 0) > 11_000_000) return jsonError('file_too_large', 413);
    const form = await req.formData().catch(() => null);
    const target = String(form?.get('target') ?? '');
    const id = String(form?.get('id') ?? '');
    const file = form?.get('file');
    if (!['tx', 'invoice'].includes(target) || !uuidSchema.safeParse(id).success || !(file instanceof File)) return jsonError('invalid_input', 400);
    const table = target === 'tx' ? 'fin_transactions' : 'fin_invoices';
    const db = getServerSupabase();
    const current = await db.from(table).select('attachments').eq('id', id).maybeSingle();
    if (current.error) throw current.error;
    if (!current.data) return jsonError('not_found', 404);
    let path: string;
    try {
      path = await storeDocument(file, target);
    } catch {
      return jsonError('invalid_input', 415);
    }
    const { error } = await db.from(table).update({ attachments: [...(current.data.attachments as string[]), path].slice(-10) }).eq('id', id);
    if (error) throw error;
    await logAdminAction(ctx, { action: 'finance.attachment_uploaded', targetType: table, targetId: id, newValue: { path } });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/finance/upload');
  }
}
