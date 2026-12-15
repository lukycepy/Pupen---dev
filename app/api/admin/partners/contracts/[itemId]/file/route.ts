import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { uuidSchema } from '@/lib/admin-content-server';
import { PARTNER_CONTRACTS_BUCKET } from '@/lib/partners';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Podepsaný odkaz (60 s) na PDF smlouvy z privátního bucketu. */
export async function GET(req: Request, { params }: { params: Promise<{ itemId: string }> }) {
  try {
    const ctx = await requireModulePermission(req, 'partners', 'view');
    const { itemId } = await params;
    if (!uuidSchema.safeParse(itemId).success) return jsonError('not_found', 404);
    const supabase = getServerSupabase();
    const { data, error } = await supabase.from('partner_contracts').select('org_id, file_path').eq('id', itemId).maybeSingle();
    if (error) throw error;
    if (!data?.file_path) return jsonError('not_found', 404);
    const { data: signed, error: signError } = await supabase.storage.from(PARTNER_CONTRACTS_BUCKET).createSignedUrl(data.file_path as string, 60);
    if (signError || !signed?.signedUrl) throw signError ?? new Error('signed_url_failed');
    await logAdminAction(ctx, { action: 'partner.contract_downloaded', targetType: 'partner', targetId: data.org_id as string });
    return NextResponse.json({ url: signed.signedUrl }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/partners/contracts/file');
  }
}
