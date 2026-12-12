import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabase-server';
import { listSelectablePriceRules, normalizePriceRules, normalizeRegistrationFields, selectPriceRule } from '@/lib/rsvp/eventRegistration';
import { getBearerToken } from '@/lib/server-auth';
import { isEarlyAccessActive, loadEventTicketing } from '@/lib/events/ticketing';
import { getModuleVisibility } from '@/lib/site/modules-server';

type EventPriceRule = ReturnType<typeof normalizePriceRules>[number];
type EventRegistrationField = ReturnType<typeof normalizeRegistrationFields>[number];

function asTrimmedString(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

export async function GET(req: Request) {
  const supabase = getServerSupabase();

  try {
    const url = new URL(req.url);
    const eventId = asTrimmedString(url.searchParams.get('eventId'));
    if (!eventId) {
      return NextResponse.json({ ok: false, error: 'EVENT_ID_REQUIRED' }, { status: 400 });
    }

    const nowIso = new Date().toISOString();
    const eventRes = await supabase
      .from('events')
      .select('id, published_at, archived_at, is_member_only, min_age, max_age')
      .eq('id', eventId)
      .is('deleted_at', null)
      .maybeSingle();

    if (eventRes.error) {
      return NextResponse.json({ ok: false, error: 'EVENT_NOT_FOUND' }, { status: 404 });
    }

    const event = eventRes.data;
    if (!event || !event.published_at || event.published_at > nowIso || event.archived_at) {
      return NextResponse.json({ ok: false, error: 'EVENT_NOT_FOUND' }, { status: 404 });
    }
    if (event.is_member_only) {
      return NextResponse.json({ ok: false, error: 'EVENT_NOT_PUBLIC' }, { status: 403 });
    }

    let priceRules: EventPriceRule[] = [];
    try {
      const query = (select: string) =>
        supabase
          .from('event_price_rules')
          .select(select)
          .eq('event_id', eventId)
          .order('sort_order', { ascending: true })
          .order('starts_at', { ascending: true });
      let res = await query('id, sort_order, label, label_en, starts_at, ends_at, amount_czk, is_active, ticket_type');
      if (res.error && /ticket_type/i.test(res.error.message)) {
        res = await query('id, sort_order, label, label_en, starts_at, ends_at, amount_czk, is_active');
      }
      if (!res.error) priceRules = normalizePriceRules(res.data || []);
    } catch {}

    let registrationFields: EventRegistrationField[] = [];
    try {
      const res = await supabase
        .from('event_registration_fields')
        .select('id, sort_order, field_key, field_type, label, label_en, placeholder, placeholder_en, helper_text, helper_text_en, options, is_required, is_active')
        .eq('event_id', eventId)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true });
      if (!res.error) registrationFields = normalizeRegistrationFields(res.data || []);
    } catch {}

    // Přihlášený člen vidí i členské vstupné (token je volitelný – anonymní návštěvník dostane veřejné ceny).
    let isMember = false;
    const bearer = getBearerToken(req);
    if (bearer) {
      try {
        const userRes = await supabase.auth.getUser(bearer);
        const userId = userRes.data.user?.id;
        if (userId) {
          const prof = await supabase.from('profiles').select('is_member').eq('id', userId).maybeSingle();
          isMember = prof.data?.is_member === true;
        }
      } catch {}
    }
    const selectableRules = listSelectablePriceRules(priceRules, { isMember });
    const selection = selectPriceRule(priceRules, { isMember });
    const activePriceRule = selection.ok ? selection.rule : null;
    // Veřejně jen pravidla, která si návštěvník může vybrat (členské ceny anonymům neukazujeme).
    const publicRules = isMember ? priceRules : priceRules.filter((rule) => rule.ticket_type !== 'member');

    return NextResponse.json({
      ok: true,
      config: {
        minAge: event.min_age ?? null,
        maxAge: event.max_age ?? null,
        priceRules: publicRules,
        selectableRules,
        isMember,
        registrationFields,
        activePriceRule,
        ticketing: await (async () => {
          if ((await getModuleVisibility('ticketing_pro').catch(() => 'hidden')) === 'hidden') return null;
          const s = await loadEventTicketing(supabase, eventId);
          return {
            lifecycle: s.lifecycle_status,
            earlyAccessUntil: isEarlyAccessActive(s) ? s.early_access_until : null,
            teamEnabled: s.team_registration_enabled,
            teamMin: s.team_min_size,
            teamMax: s.team_max_size,
            plusOneEnabled: s.plus_one_enabled,
            selfCancel: s.self_cancel_enabled,
            selfTransfer: s.self_transfer_enabled,
          };
        })(),
      },
    });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: 'RSVP_EVENT_CONFIG_ERROR', message: error instanceof Error ? error.message : 'Error' },
      { status: 500 },
    );
  }
}
