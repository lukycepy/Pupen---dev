import { NextResponse } from 'next/server';
import { loadPublicRoadmap } from '@/lib/roadmap';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/roadmap[?lang=cs|en] – aktivní veřejná roadmapa (bez dokončených položek) + souhrn. */
export async function GET(req: Request) {
  const lang = new URL(req.url).searchParams.get('lang') === 'en' ? 'en' : 'cs';
  const data = await loadPublicRoadmap(lang);
  if (!data) return NextResponse.json({ ok: false, error: 'ROADMAP_UNAVAILABLE' }, { status: 503 });
  return NextResponse.json({ ok: true, ...data }, { headers: { 'Cache-Control': 'public, max-age=0, must-revalidate' } });
}
