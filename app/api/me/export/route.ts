import { NextResponse } from 'next/server';
import { authErrorResponse, jsonError, logAdminAction, requireUser } from '@/lib/auth';
import { buildPersonalDataExport } from '@/lib/gdpr-server';
import { rateLimit } from '@/lib/rate-limit';
import { loadPublicSiteSettings } from '@/lib/site-settings-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * „Stáhnout moje data“ (SEC-013, čl. 15 a 20 GDPR): JSON se všemi osobními údaji přihlášeného účtu.
 * Jen vlastní účet, jen se zapnutou samoobsluhou v Admin → Nastavení (CUST-001: výchozí vypnuto),
 * limit 3 exporty za hodinu. Export se zapíše do audit logu (SEC-028) bez obsahu.
 */
export async function GET(req: Request) {
  try {
    const ctx = await requireUser(req);
    const settings = await loadPublicSiteSettings();
    if (!settings.gdpr_self_service.export) return jsonError('not_found', 404);
    if (!rateLimit(`me-export:${ctx.user.id}`, 3, 3600_000).ok) return jsonError('rate_limited', 429);
    const data = await buildPersonalDataExport(ctx);
    await logAdminAction(ctx, { action: 'gdpr.data_exported', targetType: 'profile', targetId: ctx.user.id });
    const date = new Date().toISOString().slice(0, 10);
    return new NextResponse(JSON.stringify(data, null, 2), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="pupen-moje-data-${date}.json"`,
        'Cache-Control': 'private, no-store, max-age=0',
      },
    });
  } catch (error) {
    return authErrorResponse(error, 'me/export');
  }
}
