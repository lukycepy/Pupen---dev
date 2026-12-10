import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { writeAdminAudit } from '@/lib/admin-audit';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { withSchemaCacheRetry } from '@/lib/schema-cache-retry';
import {
  generateSlug,
  hashLinkPassword,
  normalizeSlug,
  normalizeTargetUrl,
  validateSlug,
  type ShortLinkRow,
} from '@/lib/links/shortlinks';

export const dynamic = 'force-dynamic';

type Row = Record<string, unknown>;

function getErrorMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object' && 'message' in error) return String((error as { message?: unknown }).message || 'Error');
  return 'Error';
}

function errorResponse(error: unknown) {
  const message = getErrorMessage(error);
  const status = message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 500;
  return NextResponse.json({ error: message }, { status });
}

function isUniqueViolation(error: unknown) {
  const code = error && typeof error === 'object' && 'code' in error ? String((error as { code?: unknown }).code) : '';
  return code === '23505';
}

/** Bez hashe hesla – klient dostane jen příznak has_password. */
function toPublic(r: Row) {
  const { password_hash, ...rest } = r;
  return { ...rest, has_password: !!password_hash };
}

function actorName(user: { email?: string | null; user_metadata?: Record<string, unknown> | null }) {
  return String(user.user_metadata?.full_name || user.email || 'admin');
}

export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'links', 'view');
    const supabase = getServerSupabase();
    const url = new URL(req.url);
    const id = String(url.searchParams.get('id') || '').trim();

    if (id) {
      const days = Math.min(Math.max(Number(url.searchParams.get('days') || 30), 1), 365);
      const since = new Date(Date.now() - (days - 1) * 86400_000).toISOString().slice(0, 10);
      const stats = await withSchemaCacheRetry(supabase, () =>
        supabase.from('short_link_daily_stats').select('day, clicks').eq('link_id', id).gte('day', since).order('day', { ascending: true }),
      );
      if (stats.error) throw stats.error;
      return NextResponse.json({ ok: true, days, since, stats: stats.data || [] }, { headers: { 'Cache-Control': 'no-store' } });
    }

    const res = await withSchemaCacheRetry(supabase, () =>
      supabase.from('short_links').select('*').order('created_at', { ascending: false }).limit(1000),
    );
    if (res.error) throw res.error;
    return NextResponse.json({ ok: true, links: ((res.data || []) as Row[]).map(toPublic) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error: unknown) {
    return errorResponse(error);
  }
}

/**
 * POST – vytvoření / úprava odkazu.
 * body: { id?, slug?, autoSlug?, target_url, title?, note?, is_active?, expires_at?, password?, clearPassword? }
 * Prázdný slug (nebo autoSlug) = automaticky vygenerovaný.
 */
export async function POST(req: Request) {
  const readOnlyBlocked = await readOnlyGuardResponse(req);
  if (readOnlyBlocked) return readOnlyBlocked;
  try {
    const { user } = await requireModulePermission(req, 'links', 'edit');
    const body = (await req.json().catch(() => ({}))) as Row;
    const supabase = getServerSupabase();

    const id = body.id ? String(body.id) : '';
    const target = normalizeTargetUrl(body.target_url);
    if (!target) return NextResponse.json({ error: 'Neplatná cílová adresa (http/https nebo cesta začínající /).' }, { status: 400 });

    let slug = normalizeSlug(body.slug);
    const auto = !slug || body.autoSlug === true;
    if (!auto) {
      const err = validateSlug(slug);
      if (err) return NextResponse.json({ error: err }, { status: 400 });
    }

    let expiresAt: string | null = null;
    if (body.expires_at) {
      const t = Date.parse(String(body.expires_at));
      if (!Number.isFinite(t)) return NextResponse.json({ error: 'Neplatné datum expirace.' }, { status: 400 });
      expiresAt = new Date(t).toISOString();
    }

    const password = typeof body.password === 'string' ? body.password : '';
    if (password && (password.length < 4 || password.length > 200)) {
      return NextResponse.json({ error: 'Heslo musí mít 4–200 znaků.' }, { status: 400 });
    }

    const patch: Row = {
      target_url: target,
      title: body.title ? String(body.title).trim().slice(0, 200) : null,
      note: body.note ? String(body.note).trim().slice(0, 1000) : null,
      is_active: body.is_active !== false,
      expires_at: expiresAt,
      updated_at: new Date().toISOString(),
    };
    if (password) patch.password_hash = hashLinkPassword(password);
    else if (body.clearPassword === true) patch.password_hash = null;

    let saved: Row | null = null;
    let lastError: unknown = null;
    // Automatický slug: několik pokusů pro případ kolize.
    for (let attempt = 0; attempt < (auto ? 6 : 1); attempt++) {
      if (auto) slug = generateSlug(attempt < 3 ? 8 : 10);
      const payload = { ...patch, slug };
      const res = id
        ? await supabase.from('short_links').update(payload).eq('id', id).select('*').maybeSingle<ShortLinkRow>()
        : await supabase
            .from('short_links')
            .insert([{ ...payload, created_by: user.id, created_by_email: user.email || null }])
            .select('*')
            .single<ShortLinkRow>();
      if (!res.error) {
        saved = (res.data as unknown as Row) || null;
        break;
      }
      lastError = res.error;
      if (!isUniqueViolation(res.error)) break;
    }

    if (!saved) {
      if (lastError && isUniqueViolation(lastError)) {
        return NextResponse.json({ error: `Slug „${slug}“ už je obsazený.` }, { status: 409 });
      }
      if (lastError) throw lastError;
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    await writeAdminAudit({
      adminEmail: user.email || 'admin',
      adminName: actorName(user),
      action: id ? 'LINK_UPDATE' : 'LINK_CREATE',
      targetId: String(saved.id),
      details: {
        slug,
        target_url: target,
        expires_at: expiresAt,
        is_active: patch.is_active,
        password: password ? 'set' : body.clearPassword === true ? 'cleared' : 'unchanged',
        auto_slug: auto,
      },
    });

    return NextResponse.json({ ok: true, link: toPublic(saved) });
  } catch (error: unknown) {
    return errorResponse(error);
  }
}

export async function DELETE(req: Request) {
  const readOnlyBlocked = await readOnlyGuardResponse(req);
  if (readOnlyBlocked) return readOnlyBlocked;
  try {
    const { user } = await requireModulePermission(req, 'links', 'edit');
    const url = new URL(req.url);
    const id = String(url.searchParams.get('id') || '').trim();
    if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 });
    const supabase = getServerSupabase();
    const prev = await supabase.from('short_links').select('slug, target_url, click_count').eq('id', id).maybeSingle();
    if (prev.error) throw prev.error;
    if (!prev.data) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const del = await supabase.from('short_links').delete().eq('id', id);
    if (del.error) throw del.error;
    await writeAdminAudit({
      adminEmail: user.email || 'admin',
      adminName: actorName(user),
      action: 'LINK_DELETE',
      targetId: id,
      details: prev.data,
    });
    return NextResponse.json({ ok: true });
  } catch (error: unknown) {
    return errorResponse(error);
  }
}
