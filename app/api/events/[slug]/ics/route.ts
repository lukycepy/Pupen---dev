import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/auth';
import { SLUG_RE } from '@/lib/content';
import { buildIcs } from '@/lib/ics';
import { getEvent, getModuleAccess } from '@/lib/public-content';
import { getPublicBaseUrl } from '@/lib/public-base-url';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Stažení akce do kalendáře (EVT-035). Respektuje viditelnost modulu i akce (tajný odkaz přes ?token=). */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const url = new URL(req.url);
  const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'cs';
  const token = url.searchParams.get('token');
  if (!SLUG_RE.test(slug) || (await getModuleAccess('events')) !== 'ok') return jsonError('not_found', 404);
  const event = await getEvent(slug, token);
  if (!event) return jsonError('not_found', 404);

  const pageUrl = `${getPublicBaseUrl()}/${lang}/akce/${event.slug}${event.visibility === 'private_link' && token ? `?token=${encodeURIComponent(token)}` : ''}`;
  return new NextResponse(buildIcs(event, lang, pageUrl), {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `attachment; filename="${event.slug}.ics"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
