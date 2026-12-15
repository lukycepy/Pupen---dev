import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { ORG_COLUMNS } from '@/lib/partners';
import { getServerSupabase } from '@/lib/supabase-server';
import { orgSchema } from './schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** CRM (ADM-029): organizace + nejbližší konec smlouvy pro přehled. */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'partners', 'view');
    const supabase = getServerSupabase();
    const [orgs, contracts] = await Promise.all([
      supabase.from('partner_orgs').select(ORG_COLUMNS).order('name').limit(1000),
      supabase.from('partner_contracts').select('org_id, ends_on, renewal_notice_days').not('ends_on', 'is', null).limit(5000),
    ]);
    if (orgs.error) throw orgs.error;
    if (contracts.error) throw contracts.error;
    return NextResponse.json({ items: orgs.data ?? [], contracts: contracts.data ?? [] }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/partners');
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'partners', 'edit');
    const parsed = orgSchema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const { data, error } = await getServerSupabase().from('partner_orgs').insert({ ...parsed.data, created_by: ctx.user.id }).select('id').single();
    if (error) {
      if ((error as { code?: string }).code === '23505') return jsonError('duplicate', 409);
      if ((error as { code?: string }).code === '23503') return jsonError('invalid_input', 400);
      throw error;
    }
    await logAdminAction(ctx, { action: 'partner.created', targetType: 'partner', targetId: data.id as string, newValue: { name: parsed.data.name, kind: parsed.data.kind, is_public: parsed.data.is_public } });
    return NextResponse.json({ id: data.id }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/partners');
  }
}
