import { NextResponse } from 'next/server';
import type { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { PARTNER_CONTRACTS_BUCKET } from '@/lib/partners';
import { getServerSupabase } from '@/lib/supabase-server';

/** Podřízené záznamy organizace v CRM (kontakty, historie, smlouvy): společná logika route handlerů. */
type ChildTable = 'partner_contacts' | 'partner_interactions' | 'partner_contracts';
const AUDIT: Record<ChildTable, string> = { partner_contacts: 'partner.contact', partner_interactions: 'partner.interaction', partner_contracts: 'partner.contract' };

function summary(table: ChildTable, data: Record<string, unknown>): Record<string, unknown> {
  // Do auditu jen identifikace, ne osobní údaje kontaktů.
  if (table === 'partner_contacts') return { role: data.role };
  if (table === 'partner_interactions') return { kind: data.kind, happened_on: data.happened_on };
  return { title: data.title, ends_on: data.ends_on };
}

export async function createChild(req: Request, orgIdRaw: string, table: ChildTable, schema: z.ZodType<Record<string, unknown>>) {
  try {
    const ctx = await requireModulePermission(req, 'partners', 'edit');
    if (!uuidSchema.safeParse(orgIdRaw).success) return jsonError('not_found', 404);
    const parsed = schema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const extra = table === 'partner_contacts' ? {} : { created_by: ctx.user.id };
    const { data, error } = await getServerSupabase().from(table).insert({ ...parsed.data, ...extra, org_id: orgIdRaw }).select('id').single();
    if (error) {
      if ((error as { code?: string }).code === '23503') return jsonError('not_found', 404);
      throw error;
    }
    await logAdminAction(ctx, { action: `${AUDIT[table]}_created`, targetType: 'partner', targetId: orgIdRaw, newValue: summary(table, parsed.data) });
    return NextResponse.json({ id: data.id }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, `admin/partners/${table}`);
  }
}

export async function updateChild(req: Request, idRaw: string, table: ChildTable, schema: z.ZodType<Record<string, unknown>>) {
  try {
    const ctx = await requireModulePermission(req, 'partners', 'edit');
    if (!uuidSchema.safeParse(idRaw).success) return jsonError('not_found', 404);
    const parsed = schema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const supabase = getServerSupabase();
    let previousFile: string | null = null;
    if (table === 'partner_contracts') {
      const { data: current } = await supabase.from(table).select('file_path, ends_on').eq('id', idRaw).maybeSingle();
      previousFile = (current?.file_path as string | null) ?? null;
      // Nové datum konce = nová upomínka (AUT-018).
      if (current && current.ends_on !== parsed.data.ends_on) Object.assign(parsed.data, { reminded_on: null });
    }
    const { data, error } = await supabase.from(table).update(parsed.data).eq('id', idRaw).select('org_id').maybeSingle();
    if (error) throw error;
    if (!data) return jsonError('not_found', 404);
    if (previousFile && previousFile !== parsed.data.file_path) await supabase.storage.from(PARTNER_CONTRACTS_BUCKET).remove([previousFile]);
    await logAdminAction(ctx, { action: `${AUDIT[table]}_updated`, targetType: 'partner', targetId: data.org_id as string, newValue: summary(table, parsed.data) });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, `admin/partners/${table}`);
  }
}

export async function deleteChild(req: Request, idRaw: string, table: ChildTable) {
  try {
    const ctx = await requireModulePermission(req, 'partners', 'edit');
    if (!uuidSchema.safeParse(idRaw).success) return jsonError('not_found', 404);
    const supabase = getServerSupabase();
    const columns = table === 'partner_contracts' ? 'org_id, file_path' : 'org_id';
    const { data, error } = await supabase.from(table).delete().eq('id', idRaw).select(columns).maybeSingle();
    if (error) throw error;
    if (!data) return jsonError('not_found', 404);
    const row = data as unknown as { org_id: string; file_path?: string | null };
    if (row.file_path) await supabase.storage.from(PARTNER_CONTRACTS_BUCKET).remove([row.file_path]);
    await logAdminAction(ctx, { action: `${AUDIT[table]}_deleted`, targetType: 'partner', targetId: row.org_id });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, `admin/partners/${table}`);
  }
}
