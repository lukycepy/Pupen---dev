import { NextResponse } from 'next/server';
import { getTransitDepartures } from '@/lib/transit/departures';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const result = await getTransitDepartures();
  return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } });
}
