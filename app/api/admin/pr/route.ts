import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { writeAdminAudit } from '@/lib/admin-audit';
import { badRequest, isUuid, routeError } from '@/lib/http/route-error';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const clip = (v: unknown, n: number) => {
  const s = String(v ?? '').trim().slice(0, n);
  return s || null;
};
const KINDS = ['stat', 'file', 'link', 'contact', 'color'];
const MENTION_KINDS = ['press', 'tv', 'radio', 'online', 'czu'];

export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'pr', 'view');
    const sb = getServerSupabase();
    const [links, items, mentions] = await Promise.all([
      sb.from('ig_links').select('*').order('sort_order').order('created_at'),
      sb.from('press_kit_items').select('*').order('kind').order('sort_order'),
      sb.from('media_mentions').select('*').order('published_on', { ascending: false }).limit(500),
    ]);
    if (links.error) throw links.error;
    if (items.error) throw items.error;
    if (mentions.error) throw mentions.error;
    return NextResponse.json({ ok: true, links: links.data || [], items: items.data || [], mentions: mentions.data || [] });
  } catch (e) {
    return routeError(e);
  }
}

/** POST { action: 'link_save' | 'link_delete' | 'item_save' | 'item_delete', ... } */
export async function POST(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireModulePermission(req, 'pr', 'edit');
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const sb = getServerSupabase();
    const action = String(b.action || '');
    const id = typeof b.id === 'string' && isUuid(b.id) ? b.id : null;

    if (action === 'mention_delete') {
      if (!id) return badRequest('INVALID_ID');
      const r = await sb.from('media_mentions').delete().eq('id', id);
      if (r.error) throw r.error;
      await writeAdminAudit({ adminEmail: user.email, action: 'PR:mention_delete', targetId: id });
      return NextResponse.json({ ok: true });
    }
    if (action === 'mention_save') {
      const title = clip(b.title, 300);
      const outlet = clip(b.outlet, 160);
      const kind = String(b.kind || 'online');
      const date = String(b.published_on || '').slice(0, 10);
      const url = clip(b.url, 1000);
      if (!title || title.length < 2 || !outlet || !MENTION_KINDS.includes(kind) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return badRequest('INVALID_INPUT');
      if (url && !/^https?:\/\//i.test(url)) return badRequest('INVALID_URL');
      const row = { title, outlet, kind, published_on: date, url, excerpt: clip(b.excerpt, 1000), is_visible: b.is_visible !== false, updated_at: new Date().toISOString() };
      const r = id ? await sb.from('media_mentions').update(row).eq('id', id) : await sb.from('media_mentions').insert({ ...row, created_by_email: user.email });
      if (r.error) throw r.error;
      await writeAdminAudit({ adminEmail: user.email, action: 'PR:mention_save', targetId: id || title });
      return NextResponse.json({ ok: true });
    }
    if (action === 'link_delete' || action === 'item_delete') {
      if (!id) return badRequest('INVALID_ID');
      const r = await sb.from(action === 'link_delete' ? 'ig_links' : 'press_kit_items').delete().eq('id', id);
      if (r.error) throw r.error;
      await writeAdminAudit({ adminEmail: user.email, action: `PR:${action}`, targetId: id });
      return NextResponse.json({ ok: true });
    }
    if (action === 'link_save') {
      const title = clip(b.title_cs, 120);
      const url = clip(b.url, 500);
      if (!title || !url) return badRequest('INVALID_INPUT');
      if (!/^(https?:\/\/|\/|mailto:)/i.test(url)) return badRequest('INVALID_URL');
      const row = {
        title_cs: title, title_en: clip(b.title_en, 120), url, icon: clip(b.icon, 40),
        highlight: !!b.highlight, is_active: b.is_active !== false,
        sort_order: Number.isFinite(Number(b.sort_order)) ? Math.trunc(Number(b.sort_order)) : 0,
      };
      const r = id ? await sb.from('ig_links').update(row).eq('id', id) : await sb.from('ig_links').insert(row);
      if (r.error) throw r.error;
      await writeAdminAudit({ adminEmail: user.email, action: 'PR:link_save', targetId: id || title });
      return NextResponse.json({ ok: true });
    }
    if (action === 'item_save') {
      const kind = String(b.kind || '');
      const label = clip(b.label_cs, 160);
      const value = clip(b.value, 500);
      if (!KINDS.includes(kind) || !label || !value) return badRequest('INVALID_INPUT');
      const row = {
        kind, label_cs: label, label_en: clip(b.label_en, 160), value,
        is_active: b.is_active !== false,
        sort_order: Number.isFinite(Number(b.sort_order)) ? Math.trunc(Number(b.sort_order)) : 0,
      };
      const r = id ? await sb.from('press_kit_items').update(row).eq('id', id) : await sb.from('press_kit_items').insert(row);
      if (r.error) throw r.error;
      await writeAdminAudit({ adminEmail: user.email, action: 'PR:item_save', targetId: id || label });
      return NextResponse.json({ ok: true });
    }
    return badRequest('INVALID_ACTION');
  } catch (e) {
    return routeError(e);
  }
}
