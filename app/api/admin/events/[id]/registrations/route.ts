import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { EMAIL_RE } from '@/lib/content';
import { effectiveAccess } from '@/lib/rbac';
import {
  ADMIN_REGISTRATION_COLUMNS,
  PHONE_RE,
  REGISTRATION_LIMITS as L,
  countRegistrations,
  normalizeCustomFields,
  validateCustomAnswers,
  type AdminRegistration,
} from '@/lib/registrations';
import { loadTicketEvent, sendTicketMail } from '@/lib/registrations-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

const REG_EVENT_COLUMNS = 'id, slug, title_cs, title_en, starts_at, ends_at, capacity, price_czk, price_member_czk, waitlist_enabled, registration_enabled, custom_fields, registration_retention_days';

/** Účastníci akce (EVT-028, EVT-032): seznam, počty a nastavení potřebné pro admin a check-in. */
export async function GET(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'events', 'view');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const supabase = getServerSupabase();
    const [event, regs] = await Promise.all([
      supabase.from('events').select(REG_EVENT_COLUMNS).eq('id', id).maybeSingle(),
      supabase.from('event_registrations').select(ADMIN_REGISTRATION_COLUMNS).eq('event_id', id).order('created_at', { ascending: true }).limit(5000),
    ]);
    if (event.error) throw event.error;
    if (regs.error) throw regs.error;
    if (!event.data) return jsonError('not_found', 404);
    const items = ((regs.data ?? []) as AdminRegistration[]).map((r) => ({ ...r, amount_czk: Number(r.amount_czk) || 0 }));
    return NextResponse.json(
      {
        event: { ...event.data, custom_fields: normalizeCustomFields(event.data.custom_fields) },
        items,
        counts: countRegistrations(items),
        canEdit: effectiveAccess(ctx.profile, 'events') === 'edit',
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return authErrorResponse(error, 'admin/events/[id]/registrations');
  }
}

const PostBody = z
  .object({
    full_name: z.string().trim().min(L.nameMin).max(L.name),
    email: z.string().trim().max(L.email).regex(EMAIL_RE),
    phone: z.union([z.literal(''), z.string().trim().regex(PHONE_RE)]).optional(),
    custom_answers: z.record(z.string(), z.union([z.string().max(L.answer), z.boolean()])).default({}),
    member_price: z.boolean().default(false),
    lang: z.enum(['cs', 'en']).default('cs'),
    send_email: z.boolean().default(true),
  })
  .strict();

/**
 * Ruční přidání účastníka organizátorem. Ignoruje termíny registrace i vypnutý přepínač, kapacitu ale hlídá
 * stejná DB funkce (při plné kapacitě jde účastník na waitlist, posunout ho lze ručně).
 */
export async function POST(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'events', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const parsed = PostBody.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const body = parsed.data;

    const event = await loadTicketEvent(id);
    if (!event || event.deleted_at) return jsonError('not_found', 404);
    // Organizátor nemusí vyplnit povinná pole za účastníka, typy a možnosti se ale kontrolují.
    const answers = validateCustomAnswers(
      event.custom_fields.map((f) => ({ ...f, required: false })),
      body.custom_answers,
    );
    if (!answers) return jsonError('invalid_input', 400);

    const supabase = getServerSupabase();
    const { data, error } = await supabase.rpc('register_for_event', {
      p_event_id: id,
      p_full_name: body.full_name,
      p_email: body.email,
      p_phone: body.phone || null,
      p_custom_answers: answers,
      p_user_id: null,
      p_is_member: body.member_price,
      p_lang: body.lang,
      p_bypass_window: true,
    });
    if (error) throw error;
    const result = (data ?? {}) as { error?: string; id?: string; status?: string };
    if (result.error) return jsonError(result.error, result.error === 'not_found' ? 404 : 409);
    if (!result.id) throw new Error('register_for_event: neočekávaná odpověď');

    const { data: reg, error: regError } = await supabase
      .from('event_registrations')
      .select(`${ADMIN_REGISTRATION_COLUMNS}, ticket_token`)
      .eq('id', result.id)
      .single();
    if (regError) throw regError;
    const mailed = body.send_email ? await sendTicketMail('registered', reg, event) : false;
    await logAdminAction(ctx, {
      action: 'event_registration.added',
      targetType: 'event',
      targetId: id,
      newValue: { registration_id: result.id, status: result.status },
      details: { mailed },
    });
    const { ticket_token: _token, ...item } = reg;
    void _token;
    return NextResponse.json({ item }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/events/[id]/registrations');
  }
}
