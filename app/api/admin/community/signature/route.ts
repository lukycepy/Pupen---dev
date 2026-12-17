import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { uuidSchema } from '@/lib/admin-content-server';
import { hasModulePermission } from '@/lib/rbac';
import { getDictionary } from '@/lib/get-dictionary';
import { renderPdf } from '@/lib/office-pdf';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Podpis z přihlášky (PNG): jen správce spolkového života s přístupem k osobním údajům členů. Vrací obrázek, bez cache, s auditem. */
export async function GET(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'community', 'view');
    if (!hasModulePermission(ctx.profile, 'members', 'view')) return jsonError('forbidden', 403);
    const id = new URL(req.url).searchParams.get('id') ?? '';
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const db = getServerSupabase();
    const { data: row, error } = await db.from('member_applications').select('*').eq('id', id).maybeSingle();
    if (error) throw error;
    if (!row?.signature_path) return jsonError('not_found', 404);
    const file = await db.storage.from('application-signatures').download(row.signature_path as string);
    if (file.error || !file.data) return jsonError('not_found', 404);
    const png = Buffer.from(await file.data.arrayBuffer());
    const pdf = new URL(req.url).searchParams.get('format') === 'pdf';
    await logAdminAction(ctx, { action: pdf ? 'application.pdf_exported' : 'application.signature_viewed', targetType: 'member_application', targetId: id });
    if (pdf) {
      const a = (await getDictionary('cs')).communityPage.apply;
      const r = row as Record<string, string>;
      const body = [a.typeLabel + ': ' + (r.membership_type === 'external' ? a.typeExternal : a.typeRegular), a.firstName + ': ' + r.first_name, a.lastName + ': ' + r.last_name, a.email + ': ' + r.email, r.university_email ? a.universityEmail + ': ' + r.university_email : '', a.phone + ': ' + (r.phone || '-'), a.program + ': ' + (r.study_program || '-'), a.faculty + ': ' + (r.faculty || '-'), '', a.motivation + ':', r.motivation || '-'].filter((l) => l !== undefined).join('\n');
      const out = await renderPdf({ title: a.title, body, drawnSignature: png });
      return new NextResponse(new Uint8Array(out), { headers: { ...NO_STORE_HEADERS, 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="prihlaska-${id.slice(0, 8)}.pdf"` } });
    }
    return new NextResponse(new Uint8Array(png), { headers: { ...NO_STORE_HEADERS, 'Content-Type': 'image/png', 'X-Robots-Tag': 'noindex' } });
  } catch (error) {
    return authErrorResponse(error, 'admin/community/signature');
  }
}
