import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/server-auth';
import { getClientIp, rateLimit } from '@/lib/rate-limit';
import { routeError, badRequest } from '@/lib/http/route-error';
import { draftEventDescriptionHtmlCz, draftEventDescriptionHtmlEn, seoSuggestions, suggestEnglishText, summarizeHtmlToBullets } from '@/lib/ai/pilot';
import { moduleApiGuard } from '@/lib/site/modules-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_INPUT = 20_000;
const clip = (v: unknown, n = 300) => String(v ?? '').trim().slice(0, n);
/** Vstupy se vkládají do HTML šablony – escapujeme je. */
const esc = (v: unknown, n = 300) => clip(v, n).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

/**
 * POST /api/ai/draft – asistent pro psaní textů v adminu (šablony a návrhy z lib/ai/pilot, bez externí služby).
 * { kind: 'event_description', lang, title, date?, time?, location?, category?, isMemberOnly? } → { html }
 * { kind: 'translate', text } → { text }   (hrubý návrh EN textu k ruční korektuře)
 * { kind: 'summary', html, maxItems? } → { bullets }
 * { kind: 'seo', title, descriptionHtml?, imageUrl?, canonicalPath? } → { suggestions }
 */
export async function POST(req: Request) {
  const moduleBlocked = await moduleApiGuard(req, 'ai');
  if (moduleBlocked) return moduleBlocked;

  try {
    const { user } = await requireAdmin(req);
    const rl = await rateLimit({ bucket: 'ai_draft', key: user.id || getClientIp(req) || 'unknown', windowMs: 60_000, max: 30 });
    if (!rl.ok) return NextResponse.json({ error: 'TOO_MANY' }, { status: 429 });
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const kind = String(b.kind || '');

    if (kind === 'event_description') {
      const title = esc(b.title, 200);
      if (!title) return badRequest('INVALID_INPUT');
      const args = { title, date: esc(b.date, 40), time: esc(b.time, 40), location: esc(b.location, 200), category: esc(b.category, 80), isMemberOnly: b.isMemberOnly === true };
      return NextResponse.json({ ok: true, html: b.lang === 'en' ? draftEventDescriptionHtmlEn(args) : draftEventDescriptionHtmlCz(args) });
    }
    if (kind === 'translate') {
      const text = clip(b.text, MAX_INPUT);
      if (!text) return badRequest('INVALID_INPUT');
      return NextResponse.json({ ok: true, text: suggestEnglishText(text) });
    }
    if (kind === 'summary') {
      const html = clip(b.html, MAX_INPUT);
      const max = Math.min(Math.max(Number(b.maxItems) || 8, 1), 20);
      return NextResponse.json({ ok: true, bullets: summarizeHtmlToBullets(html, max).bullets });
    }
    if (kind === 'seo') {
      return NextResponse.json({
        ok: true,
        suggestions: seoSuggestions({ title: clip(b.title, 300), descriptionHtml: clip(b.descriptionHtml, MAX_INPUT), imageUrl: clip(b.imageUrl, 500) || null, canonicalPath: clip(b.canonicalPath, 300) || undefined }),
      });
    }
    return badRequest('INVALID_ACTION');
  } catch (e) {
    return routeError(e);
  }
}
