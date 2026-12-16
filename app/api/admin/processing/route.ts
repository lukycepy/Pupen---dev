import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { LEGAL_BASES, PURPOSE_COLUMNS } from '@/lib/processing';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Registr účelů zpracování s historií verzí a počty udělených souhlasů (SEC-012). */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'settings', 'view');
    const supabase = getServerSupabase();
    const [purposes, consents, history] = await Promise.all([
      supabase.from('processing_purposes').select(PURPOSE_COLUMNS).order('key'),
      supabase.from('user_consents').select('document_type, document_version, revoked_at').limit(100000),
      supabase.from('processing_purpose_versions').select('key, version, changed_at').order('changed_at', { ascending: false }).limit(200),
    ]);
    for (const r of [purposes, consents, history]) if (r.error) throw r.error;
    const counts = new Map<string, { type: string; version: string; active: number; revoked: number }>();
    for (const c of consents.data ?? []) {
      const id = `${c.document_type}@${c.document_version}`;
      const row = counts.get(id) ?? { type: c.document_type as string, version: c.document_version as string, active: 0, revoked: 0 };
      if (c.revoked_at) row.revoked++;
      else row.active++;
      counts.set(id, row);
    }
    return NextResponse.json({ items: purposes.data, consents: [...counts.values()], history: history.data }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/processing');
  }
}

const Body = z
  .object({
    key: z.string().regex(/^[a-z][a-z0-9_]{1,40}$/),
    name_cs: z.string().trim().min(1).max(160),
    name_en: z.string().trim().max(160),
    legal_basis: z.enum(LEGAL_BASES),
    data_categories: z.string().trim().max(500),
    recipients: z.string().trim().max(500),
    retention: z.string().trim().max(300),
    consent_type: z.string().regex(/^[a-z][a-z0-9_]*$/).max(40).nullable(),
    is_public: z.boolean(),
  })
  .strict();

/** Založení nebo úprava účelu; každá změna zvýší verzi a uloží její podobu. */
export async function PUT(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'settings', 'edit');
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const supabase = getServerSupabase();
    const { data: current, error } = await supabase.from('processing_purposes').select('version').eq('key', parsed.data.key).maybeSingle();
    if (error) throw error;
    const row = { ...parsed.data, version: (current?.version ?? 0) + 1, updated_at: new Date().toISOString() };
    const { error: saveError } = await supabase.from('processing_purposes').upsert(row, { onConflict: 'key' });
    if (saveError) throw saveError;
    const { error: historyError } = await supabase.from('processing_purpose_versions').insert({ key: row.key, version: row.version, snapshot: row, changed_by: ctx.user.id });
    if (historyError) throw historyError;
    await logAdminAction(ctx, { action: 'processing.saved', targetType: 'processing_purpose', targetId: row.key, details: { version: row.version } });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/processing');
  }
}
