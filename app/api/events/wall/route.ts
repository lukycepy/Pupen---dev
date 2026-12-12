import { NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { getServerSupabase } from '@/lib/supabase-server';
import { getPublishedEvent } from '@/lib/events/live';
import { guardPublicPostNoBody } from '@/lib/public-post-guard';
import { isUuid } from '@/lib/http/route-error';
import { createNotifications, findUserIdsWithModule } from '@/lib/notifications/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BYTES = 8 * 1024 * 1024;

function sniff(buf: Buffer): { ext: string; type: string } | null {
  if (buf.length > 12 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: 'jpg', type: 'image/jpeg' };
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { ext: 'png', type: 'image/png' };
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return { ext: 'webp', type: 'image/webp' };
  return null;
}
const clip = (v: FormDataEntryValue | null, n: number) => {
  const s = typeof v === 'string' ? v.trim().slice(0, n) : '';
  return s || null;
};

/** multipart: event, file, caption?, nick?, hp (honeypot). Ukládá se jako pending. */
export async function POST(req: Request) {
  try {
    const g = await guardPublicPostNoBody(req, { keyPrefix: 'event_wall_upload', windowMs: 10 * 60_000, max: 6 });
    if (!g.ok) return g.response;
    const form = await req.formData();
    if (String(form.get('hp') || '')) return NextResponse.json({ ok: true });
    const id = String(form.get('event') || '');
    const file = form.get('file');
    if (!isUuid(id) || !(file instanceof File)) return NextResponse.json({ error: 'INVALID_INPUT' }, { status: 400 });
    if (file.size <= 0 || file.size > MAX_BYTES) return NextResponse.json({ error: 'FILE_TOO_LARGE' }, { status: 413 });
    const ev = await getPublishedEvent(id);
    if (!ev || !ev.wall_enabled) return NextResponse.json({ error: 'WALL_DISABLED' }, { status: 403 });
    const buf = Buffer.from(await file.arrayBuffer());
    const kind = sniff(buf);
    if (!kind) return NextResponse.json({ error: 'INVALID_FILE_TYPE' }, { status: 415 });
    const sb = getServerSupabase();
    const path = `${id}/${randomUUID()}.${kind.ext}`;
    const up = await sb.storage.from('event_wall').upload(path, buf, { contentType: kind.type, upsert: false });
    if (up.error) throw up.error;
    const url = sb.storage.from('event_wall').getPublicUrl(path).data.publicUrl;
    const ins = await sb.from('event_wall_photos').insert({ event_id: id, image_url: url, caption: clip(form.get('caption'), 140), author_nick: clip(form.get('nick'), 40), status: 'pending' });
    if (ins.error) throw ins.error;
    // Moderátorům fotostěny: nanejvýš jedna notifikace za akci a hodinu.
    try {
      const hour = new Date().toISOString().slice(0, 13);
      const moderators = await findUserIdsWithModule('event_live', 'edit');
      await createNotifications(
        moderators.map((userId) => ({
          userId,
          type: 'moderation' as const,
          title: `Fotostěna: nové fotky ke schválení`,
          body: String((ev as { title?: string }).title || ''),
          linkUrl: '/cs/admin/dashboard#event_live',
          dedupeKey: `moderation:wall:${id}:${userId}:${hour}`,
        })),
      );
    } catch {}
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'UPLOAD_FAILED' }, { status: 500 });
  }
}
