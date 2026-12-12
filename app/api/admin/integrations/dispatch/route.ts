import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { badRequest, isUuid, routeError } from '@/lib/http/route-error';
import { dispatchWebhookEvent } from '@/lib/integrations/webhooks';
import { stripHtmlToText } from '@/lib/richtext-shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SITE = (process.env.NEXT_PUBLIC_SITE_URL || 'https://pupen.org').replace(/\/+$/, '');
const isLive = (publishedAt: string | null) => !!publishedAt && Date.parse(publishedAt) <= Date.now();

/**
 * POST { kind: 'event' | 'news', id } – po publikaci z adminu rozešle `event.published` / `news.published`.
 * Server sám ověří, že záznam je skutečně zveřejněný; každá publikace se rozešle jen jednou.
 */
export async function POST(req: Request) {
  try {
    const b = (await req.json().catch(() => ({}))) as { kind?: unknown; id?: unknown };
    const kind = b.kind === 'news' ? 'news' : b.kind === 'event' ? 'event' : null;
    if (!kind || !isUuid(b.id)) return badRequest('INVALID_INPUT');
    await requireModulePermission(req, kind === 'event' ? 'events' : 'news', 'edit');
    const sb = getServerSupabase();

    if (kind === 'event') {
      const r = await sb.from('events').select('id, title, date, location, description, published_at, archived_at, is_member_only').eq('id', b.id).maybeSingle();
      if (r.error) throw r.error;
      const ev = r.data;
      if (!ev || !isLive(ev.published_at) || ev.archived_at) return NextResponse.json({ ok: true, skipped: true });
      const res = await dispatchWebhookEvent('event.published', ev.id, {
        id: ev.id,
        title: ev.title,
        date: ev.date,
        location: ev.location,
        summary: stripHtmlToText(String(ev.description || '')).slice(0, 400),
        member_only: !!ev.is_member_only,
        url: `${SITE}/cs/akce/${ev.id}`,
      });
      return NextResponse.json({ ok: true, ...res });
    }

    const r = await sb.from('posts').select('id, title, excerpt, published_at, status').eq('id', b.id).maybeSingle();
    if (r.error) throw r.error;
    const p = r.data;
    if (!p || !isLive(p.published_at) || p.status === 'archived') return NextResponse.json({ ok: true, skipped: true });
    const res = await dispatchWebhookEvent('news.published', p.id, {
      id: p.id,
      title: p.title,
      summary: stripHtmlToText(String(p.excerpt || '')).slice(0, 400),
      url: `${SITE}/cs/novinky/${p.id}`,
    });
    return NextResponse.json({ ok: true, ...res });
  } catch (e) {
    return routeError(e);
  }
}
