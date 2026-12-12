import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { isUuid, routeError } from '@/lib/http/route-error';
import { buildGiftVoucherPdf } from '@/lib/pdf/gift-voucher';
import type { GiftVoucherRow } from '@/lib/promo/vouchers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/admin/merch/vouchers/:id/pdf – PDF dárkového poukazu s kódem a QR. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireModulePermission(req, 'merch', 'view');
    const { id } = await params;
    if (!isUuid(id)) return NextResponse.json({ error: 'INVALID_ID' }, { status: 400 });
    const res = await getServerSupabase().from('gift_vouchers').select('*').eq('id', id).maybeSingle();
    if (res.error) throw res.error;
    if (!res.data) return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });
    const v = res.data as GiftVoucherRow;
    const bytes = await buildGiftVoucherPdf(v);
    return new NextResponse(Buffer.from(bytes), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="poukaz-${v.code}.pdf"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (e) {
    return routeError(e);
  }
}
