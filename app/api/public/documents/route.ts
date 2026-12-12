import { NextResponse } from 'next/server';
import { listPublicDocuments } from '@/lib/documents/public';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET – seznam veřejných dokumentů (bez cest k souborům; stažení přes /api/public/documents/[id]). */
export async function GET() {
  const items = await listPublicDocuments();
  return NextResponse.json({ ok: true, items }, { headers: { 'Cache-Control': 'public, max-age=60' } });
}
