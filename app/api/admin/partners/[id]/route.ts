import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { diffFields, readJson, uuidSchema } from '@/lib/admin-content-server';
import { CONTACT_COLUMNS, CONTRACT_COLUMNS, INTERACTION_COLUMNS, ORG_COLUMNS, PARTNER_CONTRACTS_BUCKET } from '@/lib/partners';
import { getServerSupabase } from '@/lib/supabase-server';
import { orgSchema } from '../schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Params) {
  try {
    await requireModulePermission(req, 'partners', 'view');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const supabase = getServerSupabase();
    const { data: org, error } = await supabase.from('partner_orgs').select(ORG_COLUMNS).eq('id', id).maybeSingle();
    if (error) throw error;
    if (!org) return jsonError('not_found', 404);
    const [contacts, interactions, contracts] = await Promise.all([
      supabase.from('partner_contacts').select(CONTACT_COLUMNS).eq('org_id', id).order('name'),
      supabase.from('partner_interactions').select(INTERACTION_COLUMNS).eq('org_id', id).order('happened_on', { ascending: false }).limit(200),
      supabase.from('partner_contracts').select(CONTRACT_COLUMNS).eq('org_id', id).order('ends_on', { ascending: false, nullsFirst: false }),
    ]);
    for (const r of [contacts, interactions, contracts]) if (r.error) throw r.error;
    return NextResponse.json(
      {
        org,
        contacts: contacts.data ?? [],
        interactions: interactions.data ?? [],
        // Cesta k souboru ven nejde, jen příznak; stažení přes /contracts/[id]/file.
        contracts: (contracts.data ?? []).map(({ file_path, ...c }) => ({ ...c, value_czk: c.value_czk === null ? null : Number(c.value_czk), has_file: !!file_path })),
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return authErrorResponse(error, 'admin/partners/[id]');
  }
}

export async function PATCH(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'partners', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const parsed = orgSchema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const supabase = getServerSupabase();
    const { data: current, error: loadError } = await supabase.from('partner_orgs').select(ORG_COLUMNS).eq('id', id).maybeSingle();
    if (loadError) throw loadError;
    if (!current) return jsonError('not_found', 404);
    // Nový termín follow-upu = nová upomínka.
    const reset = current.next_followup_on !== parsed.data.next_followup_on ? { followup_reminded_on: null } : {};
    const { error } = await supabase.from('partner_orgs').update({ ...parsed.data, ...reset }).eq('id', id);
    if (error) {
      if ((error as { code?: string }).code === '23505') return jsonError('duplicate', 409);
      if ((error as { code?: string }).code === '23503') return jsonError('invalid_input', 400);
      throw error;
    }
    const { oldValue, newValue } = diffFields(current as Record<string, unknown>, parsed.data);
    await logAdminAction(ctx, { action: 'partner.updated', targetType: 'partner', targetId: id, oldValue, newValue });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/partners/[id]');
  }
}

export async function DELETE(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'partners', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const supabase = getServerSupabase();
    const { data: files } = await supabase.from('partner_contracts').select('file_path').eq('org_id', id).not('file_path', 'is', null);
    const { data, error } = await supabase.from('partner_orgs').delete().eq('id', id).select('name').maybeSingle();
    if (error) throw error;
    if (!data) return jsonError('not_found', 404);
    const paths = (files ?? []).map((f) => f.file_path as string);
    if (paths.length) await supabase.storage.from(PARTNER_CONTRACTS_BUCKET).remove(paths);
    await logAdminAction(ctx, { action: 'partner.deleted', targetType: 'partner', targetId: id, oldValue: data });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/partners/[id]');
  }
}
