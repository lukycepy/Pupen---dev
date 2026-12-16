import { NextResponse } from 'next/server';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { getReaderSupabase, listEvents } from '@/lib/public-content';
import { visibleShowcase } from '@/lib/showcase-server';

export const dynamic = 'force-dynamic';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Widget nejbližších akcí pro web FAPPZ (WEB-038): samostatné HTML bez skriptů a cookies, jen veřejné akce. */
export async function GET(req: Request) {
  if (!(await visibleShowcase())?.embed) return new NextResponse('404', { status: 404 });
  const lang = normalizeLocale(new URL(req.url).searchParams.get('lang') ?? 'cs');
  const t = (await getDictionary(lang)).showcasePage.embed;
  const base = getPublicBaseUrl();
  const events = await listEvents({ client: await getReaderSupabase({ withSession: false }), limit: 3 });
  const items = events.map((e) => `<li><a href="${esc(`${base}/${lang}/akce/${e.slug}`)}" target="_blank" rel="noopener">${esc((lang === 'en' && e.title_en) || e.title_cs)}</a><br><small>${esc(new Date(e.starts_at).toLocaleString(lang === 'en' ? 'en-GB' : 'cs-CZ', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Prague' }))}</small></li>`).join('');
  const html = `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(t.title)}</title><style>body{font:14px system-ui,sans-serif;margin:0;padding:12px;border:2px solid #000;border-radius:16px;background:#fff;color:#000}h1{font-size:16px;margin:0 0 8px}ul{list-style:none;padding:0;margin:0}li{margin:0 0 8px}a{color:#15803d;font-weight:700}@media(prefers-color-scheme:dark){body{background:#000;color:#fff;border-color:#fff}a{color:#4ade80}}</style></head><body><h1>${esc(t.title)}</h1><ul>${items || `<li>${esc(t.empty)}</li>`}</ul></body></html>`;
  return new NextResponse(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300' } });
}
