import { NextResponse } from 'next/server';
import { getReadOnlyStatus, toPublicReadOnlyStatus } from '@/lib/security/read-only';

export const dynamic = 'force-dynamic';

/** Veřejný stav Read-Only režimu pro banner na webu a indikátor v administraci. */
export async function GET() {
  const status = await getReadOnlyStatus();
  return NextResponse.json(
    { ok: true, ...toPublicReadOnlyStatus(status) },
    { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=10, stale-while-revalidate=20' } },
  );
}
