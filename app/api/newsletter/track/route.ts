import { NextResponse } from 'next/server';
import { getClientIp } from '@/lib/client-ip';
import { TOKEN_RE } from '@/lib/newsletter-server';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

/** Otevření (?o=) a proklik (?c=&l=). Přesměrovává jen na odkazy uložené u kampaně; IP se neukládá. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const token = q.get('o') ?? q.get('c') ?? '';
  const click = q.has('c');
  let target = getPublicBaseUrl();
  if (TOKEN_RE.test(token) && rateLimit(`nl-track:${getClientIp(req.headers) ?? 'unknown'}`, 120, 60_000).ok) {
    try {
      const db = getServerSupabase();
      const { data } = await db.from('nl_sends').select('id, subscriber_id, opened_at, clicked_at, nl_campaigns(links)').eq('token', token).maybeSingle();
      if (data) {
        const now = new Date().toISOString();
        await db.from('nl_sends').update({ opened_at: data.opened_at ?? now, ...(click ? { clicked_at: data.clicked_at ?? now } : {}) }).eq('id', data.id);
        if (data.subscriber_id) await db.from('nl_subscribers').update({ last_open_at: now }).eq('id', data.subscriber_id);
        const links = (data.nl_campaigns as unknown as { links: string[] }).links;
        if (click) target = links[Number(q.get('l'))] ?? target;
      }
    } catch (error) {
      console.error('[newsletter/track]', error instanceof Error ? error.message : error);
    }
  }
  if (click) return NextResponse.redirect(target);
  return new Response(new Uint8Array(GIF), { headers: { 'Content-Type': 'image/gif', 'Cache-Control': 'no-store' } });
}
