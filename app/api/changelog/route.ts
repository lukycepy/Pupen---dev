import { NextResponse } from 'next/server';
import { loadChangelog } from '@/lib/changelog';
import { isSandboxEnv } from '@/lib/env/sandbox';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/changelog[?lang=cs|en] – strukturovaný changelog (data/changelog.json + auto záznamy z deploye + DB changelog_entries). */
export async function GET(req: Request) {
  if (!isSandboxEnv(new URL(req.url).hostname)) return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });
  try {
    const lang = new URL(req.url).searchParams.get('lang');
    const data = await loadChangelog();
    const releases =
      lang === 'cs' || lang === 'en'
        ? data.releases.map((r) => ({
            version: r.version,
            date: r.date,
            title: r.title[lang] || r.title.cs,
            items: r.items.map((i) => ({ type: i.type, area: i.area, access: i.access, href: i.href ? `/${lang}${i.href === '/' ? '' : i.href}` : null, text: i.text[lang] || i.text.cs })),
          }))
        : data.releases;
    return NextResponse.json(
      { ok: true, latest: data.releases[0]?.version || null, count: data.releases.length, releases },
      { headers: { 'Cache-Control': 'public, max-age=0, must-revalidate' } },
    );
  } catch (error) {
    console.error('[api/changelog]', error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false, error: 'CHANGELOG_UNAVAILABLE' }, { status: 500 });
  }
}
