import { NextResponse } from 'next/server';
import { checkServices } from '@/lib/status-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Veřejný stav služeb (jen ok / down / off, žádné interní údaje). 503 jen když služba spadla. */
export async function GET() {
  const report = await checkServices();
  return NextResponse.json(report, { status: report.overall === 'ok' ? 200 : 503, headers: { 'Cache-Control': 'public, max-age=15' } });
}
