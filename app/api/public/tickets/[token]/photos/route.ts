import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, jsonError } from '@/lib/auth';
import { getClientIp } from '@/lib/client-ip';
import { rateLimit } from '@/lib/rate-limit';
import { TICKET_TOKEN_RE } from '@/lib/registrations';
import { getTicketByToken } from '@/lib/registrations-server';
import { processPhoto, visibleShowcase } from '@/lib/showcase-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Fotka od účastníka přes tajný odkaz vstupenky (EVT-034): po začátku akce, nejvýš 10, čeká na schválení. */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!TICKET_TOKEN_RE.test(token)) return jsonError('not_found', 404);
  if (!rateLimit(`ticket-photo:${getClientIp(req.headers) ?? 'unknown'}`, 30, 600_000).ok) return jsonError('rate_limited', 429);
  if (Number(req.headers.get('content-length') ?? 0) > 16 * 1024 * 1024) return jsonError('invalid', 413);
  try {
    if (!(await visibleShowcase())) return jsonError('not_found', 404);
    const ticket = await getTicketByToken(token);
    if (!ticket || ticket.status !== 'confirmed') return jsonError('not_found', 404);
    if (Date.parse(ticket.event.starts_at) > Date.now()) return jsonError('too_early', 409);
    const form = await req.formData().catch(() => null);
    const file = form?.get('file');
    if (!(file instanceof File) || file.size > 15 * 1024 * 1024 || form?.get('consent') !== 'on') return jsonError('invalid', 400);
    const db = getServerSupabase();
    const count = (await db.from('gallery_photos').select('id', { count: 'exact', head: true }).eq('registration_id', ticket.id)).count ?? 0;
    if (count >= 10) return jsonError('rate_limited', 429);
    const image = await processPhoto(Buffer.from(await file.arrayBuffer())).catch(() => null);
    if (!image) return jsonError('invalid', 400);
    const find = () => db.from('gallery_albums').select('id').eq('event_id', ticket.event.id).maybeSingle();
    let album = (await find()).data;
    if (!album) {
      // Album k akci vzniká skryté; zveřejní ho správce. Souběh řeší unikátní index.
      await db.from('gallery_albums').insert({ event_id: ticket.event.id, slug: `akce-${ticket.event.id.slice(0, 13)}`, title_cs: ticket.event.title_cs.slice(0, 160), title_en: (ticket.event.title_en ?? '').slice(0, 160), taken_on: ticket.event.starts_at.slice(0, 10), published: false });
      album = (await find()).data;
    }
    if (!album) throw new Error('album');
    const name = `${album.id}/${randomUUID()}`;
    const storage = db.storage.from('gallery');
    for (const r of await Promise.all([storage.upload(`${name}.jpg`, image.full, { contentType: 'image/jpeg' }), storage.upload(`${name}.webp`, image.thumb, { contentType: 'image/webp' })])) if (r.error) throw r.error;
    const { error } = await db.from('gallery_photos').insert({ album_id: album.id, path: `${name}.jpg`, thumb: `${name}.webp`, approved: false, registration_id: ticket.id , blurry: image.blurry });
    if (error) throw error;
    return NextResponse.json({ ok: true }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[tickets/photos]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
