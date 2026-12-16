import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { TICKET_TOKEN_RE, type CheckInResult, type RegistrationStatus } from '@/lib/registrations';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

const CHECK_IN_COLUMNS = 'id, full_name, email, status, payment_status, variable_symbol, custom_answers, checked_in_at, anonymized_at';

type Row = {
  id: string;
  full_name: string;
  email: string;
  status: RegistrationStatus;
  payment_status: string;
  variable_symbol: string | null;
  custom_answers: Record<string, unknown>;
  checked_in_at: string | null;
  anonymized_at: string | null;
};

async function counts(eventId: string) {
  const supabase = getServerSupabase();
  const [valid, checked] = await Promise.all([
    supabase.from('event_registrations').select('id', { count: 'exact', head: true }).eq('event_id', eventId).eq('status', 'confirmed'),
    supabase.from('event_registrations').select('id', { count: 'exact', head: true }).eq('event_id', eventId).not('checked_in_at', 'is', null),
  ]);
  if (valid.error) throw valid.error;
  if (checked.error) throw checked.error;
  return { confirmed: valid.count ?? 0, checked_in: checked.count ?? 0 };
}

/** Data pro čtečku: počítadlo a seznam pro ruční vyhledání podle jména, e-mailu nebo VS (EVT-013). */
export async function GET(req: Request, { params }: Params) {
  try {
    await requireModulePermission(req, 'events', 'view');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const supabase = getServerSupabase();
    const { data, error } = await supabase
      .from('event_registrations')
      .select(`${CHECK_IN_COLUMNS}, ticket_token`)
      .eq('event_id', id)
      .neq('status', 'cancelled')
      .is('anonymized_at', null)
      .order('full_name')
      .limit(5000);
    if (error) throw error;
    // Token sám se neposílá, jen jeho otisk pro offline ověření QR (EVT-012).
    const items = (data ?? []).map((row) => {
      const { ticket_token, ...rest } = row as unknown as Row & { ticket_token: string };
      return { ...rest, token_hash: createHash('sha256').update(ticket_token).digest('hex') };
    });
    return NextResponse.json({ items, counts: await counts(id) }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/events/[id]/check-in');
  }
}

// `at` = čas naskenování v offline režimu (EVT-012), přijímá se jen z posledních 48 hodin.
const at = z.string().datetime().optional();
const Body = z.union([z.object({ token: z.string().regex(TICKET_TOKEN_RE), at }).strict(), z.object({ registration_id: uuidSchema, at }).strict()]);

/**
 * Odbavení na vstupu (EVT-011/013/014). Zápis je jediný podmíněný UPDATE (jen potvrzená a dosud neodbavená
 * vstupenka), takže dvě čtečky současně nemohou odbavit stejnou vstupenku dvakrát.
 */
export async function POST(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'events', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const by = 'token' in parsed.data ? { column: 'ticket_token', value: parsed.data.token } : { column: 'id', value: parsed.data.registration_id };

    const scanned = parsed.data.at ? Date.parse(parsed.data.at) : NaN;
    const checkedAt = scanned <= Date.now() && scanned > Date.now() - 48 * 3600_000 ? new Date(scanned) : new Date();

    const supabase = getServerSupabase();
    const { data: updated, error } = await supabase
      .from('event_registrations')
      .update({ checked_in_at: checkedAt.toISOString(), checked_in_by: ctx.user.id })
      .eq(by.column, by.value)
      .eq('event_id', id)
      .eq('status', 'confirmed')
      .is('checked_in_at', null)
      .is('anonymized_at', null)
      .select(CHECK_IN_COLUMNS)
      .maybeSingle();
    if (error) throw error;

    let result: CheckInResult;
    let row: Row | null = (updated as Row | null) ?? null;
    if (row) {
      result = 'ok';
      await logAdminAction(ctx, { action: 'event_registration.checked_in', targetType: 'event', targetId: id, details: { registration_id: row.id } });
    } else {
      const { data: found, error: findError } = await supabase.from('event_registrations').select(CHECK_IN_COLUMNS).eq(by.column, by.value).eq('event_id', id).maybeSingle();
      if (findError) throw findError;
      row = (found as Row | null) ?? null;
      if (!row || row.anonymized_at) result = 'invalid';
      else if (row.checked_in_at) result = 'already';
      else if (row.status === 'pending_payment') result = 'unpaid';
      else if (row.status === 'waitlist') result = 'waitlist';
      else if (row.status === 'cancelled') result = 'cancelled';
      else result = 'invalid';
      if (result === 'invalid') row = null;
    }

    return NextResponse.json({ result, registration: row, counts: await counts(id) }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/events/[id]/check-in');
  }
}
