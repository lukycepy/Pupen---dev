import { NextResponse } from 'next/server';
import { getTransitDepartures } from '@/lib/transit/departures';
import { moduleApiGuard } from '@/lib/site/modules-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const moduleBlocked = await moduleApiGuard(req, 'mhd');
  if (moduleBlocked) return moduleBlocked;

  const result = await getTransitDepartures();
  return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } });
}
