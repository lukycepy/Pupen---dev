import { NextResponse } from 'next/server';
import { authErrorResponse, jsonError, requireUser } from '@/lib/auth';
import { uuidSchema } from '@/lib/admin-content-server';
import { MEMBER_DOCUMENTS_BUCKET } from '@/lib/members';
import { ModuleHidden, assertMemberModule, canReadMemberDocuments, loadMemberProfile } from '@/lib/members-server';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Stažení interního dokumentu. Soubory leží v privátním bucketu; člen (nebo správce modulu members)
 * dostane přesměrování na podepsaný odkaz platný 60 s. Odkaz z portálu je obyčejný GET, proto stačí cookie.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    await assertMemberModule(ctx, 'members');
    if (!rateLimit(`members-doc:${ctx.user.id}`, 60, 60_000).ok) return jsonError('rate_limited', 429);
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const member = await loadMemberProfile(ctx.user.id);
    if (!canReadMemberDocuments(ctx.profile, member)) return jsonError('forbidden', 403);

    const supabase = getServerSupabase();
    const { data, error } = await supabase.from('member_documents').select('file_url').eq('id', id).maybeSingle();
    if (error) throw error;
    if (!data) return jsonError('not_found', 404);
    const { data: signed, error: signError } = await supabase.storage.from(MEMBER_DOCUMENTS_BUCKET).createSignedUrl(data.file_url as string, 60);
    if (signError || !signed?.signedUrl) throw signError ?? new Error('signed_url_failed');
    return NextResponse.redirect(signed.signedUrl, { status: 302, headers: { 'Cache-Control': 'private, no-store, max-age=0', 'Referrer-Policy': 'no-referrer' } });
  } catch (error) {
    if (error instanceof ModuleHidden) return jsonError('not_found', 404);
    return authErrorResponse(error, 'members/documents/download');
  }
}
