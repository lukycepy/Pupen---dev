import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabase-server';
import { extractDocumentsPath } from '@/lib/documents/storage';
import { getClientIp, rateLimit } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET – stažení veřejného dokumentu: krátkodobý podepsaný odkaz (302). Jiné než veřejné dokumenty → 404. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const rl = await rateLimit({ bucket: 'public_doc_dl', key: getClientIp(req) || 'unknown', windowMs: 60_000, max: 30 });
  if (!rl.ok) return NextResponse.json({ ok: false, error: 'RATE_LIMIT' }, { status: 429 });
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ ok: false, error: 'NOT_FOUND' }, { status: 404 });
  const supabase = getServerSupabase();
  const doc = await supabase.from('documents').select('id, file_url, access_level, is_member_only, published_at').eq('id', id).maybeSingle();
  const d = doc.data as { file_url?: string | null; access_level?: string | null; is_member_only?: boolean | null; published_at?: string | null } | null;
  const published = !d?.published_at || new Date(d.published_at).getTime() <= Date.now();
  if (doc.error || !d || d.access_level !== 'public' || d.is_member_only === true || !published) {
    return NextResponse.json({ ok: false, error: 'NOT_FOUND' }, { status: 404 });
  }
  const fileUrl = String(d.file_url || '');
  const path = extractDocumentsPath(fileUrl);
  if (!path) {
    if (/^https:\/\//i.test(fileUrl)) return NextResponse.redirect(fileUrl, 302);
    return NextResponse.json({ ok: false, error: 'NOT_FOUND' }, { status: 404 });
  }
  const signed = await supabase.storage.from('documents').createSignedUrl(path, 600, { download: true });
  if (signed.error || !signed.data?.signedUrl) return NextResponse.json({ ok: false, error: 'NOT_FOUND' }, { status: 404 });
  return NextResponse.redirect(signed.data.signedUrl, 302);
}
