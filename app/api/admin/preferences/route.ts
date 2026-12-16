import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireModulePermission } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Osobní nastavení administrace (ADM-007 widgety, ADM-021 pohledy). Klíč určuje potřebné oprávnění. */
const KEYS = { dashboard: 'dashboard', 'views.users': 'users', 'views.news': 'news' } as const;
type Key = keyof typeof KEYS;
const keySchema = z.enum(Object.keys(KEYS) as [Key, ...Key[]]);

const view = z.object({ name: z.string().trim().min(1).max(40), filters: z.record(z.string().max(30), z.string().max(100)) }).strict();
const VALUES = {
  dashboard: z.object({ hidden: z.array(z.string().max(30)).max(20) }).strict(),
  'views.users': z.object({ views: z.array(view).max(20) }).strict(),
  'views.news': z.object({ views: z.array(view).max(20) }).strict(),
};

export async function GET(req: Request) {
  try {
    const key = keySchema.safeParse(new URL(req.url).searchParams.get('key'));
    const ctx = await requireModulePermission(req, key.success ? KEYS[key.data] : 'dashboard', 'view');
    if (!key.success) return jsonError('invalid_input', 400);
    const { data, error } = await getServerSupabase().from('admin_preferences').select('value').eq('user_id', ctx.user.id).eq('key', key.data).maybeSingle();
    if (error) throw error;
    return NextResponse.json({ value: data?.value ?? null }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/preferences');
  }
}

export async function PUT(req: Request) {
  try {
    const body = (await readJson(req)) as { key?: unknown; value?: unknown } | null;
    const key = keySchema.safeParse(body?.key);
    // Jde jen o vlastní nastavení, proto stačí právo číst danou záložku.
    const ctx = await requireModulePermission(req, key.success ? KEYS[key.data] : 'dashboard', 'view');
    if (!key.success) return jsonError('invalid_input', 400);
    const value = VALUES[key.data].safeParse(body?.value);
    if (!value.success) return jsonError('invalid_input', 400);
    const { error } = await getServerSupabase().from('admin_preferences').upsert({ user_id: ctx.user.id, key: key.data, value: value.data, updated_at: new Date().toISOString() }, { onConflict: 'user_id,key' });
    if (error) throw error;
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/preferences');
  }
}
