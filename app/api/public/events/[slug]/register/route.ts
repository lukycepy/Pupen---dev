import { NextResponse } from 'next/server';
import type { SiteModule } from '@/lib/content';
import { subscribe } from '@/lib/newsletter-server';
import { z } from 'zod';
import { NO_STORE_HEADERS, jsonError, logSystemAction } from '@/lib/auth';
import { getClientIp } from '@/lib/client-ip';
import { EMAIL_RE, SLUG_RE } from '@/lib/content';
import { getEvent, getModuleAccess } from '@/lib/public-content';
import { rateLimit } from '@/lib/rate-limit';
import { CODE_RE, GUESTS_MAX, PHONE_RE, REGISTRATION_HONEYPOT, REGISTRATION_LIMITS as L, emailDomainAllowed, memberEarlyAccess, registrationWindow, validateCustomAnswers, type RegistrationStatus } from '@/lib/registrations';
import { teamMembers, teamSizeOk } from '@/lib/event-program';
import { loadTicketEvent, optionalUser, sendTicketMail } from '@/lib/registrations-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BODY = 16_384;
const MINUTE = 60_000;

const Body = z
  .object({
    full_name: z.string().trim().min(L.nameMin).max(L.name),
    email: z.string().trim().max(L.email).regex(EMAIL_RE),
    phone: z.union([z.literal(''), z.string().trim().regex(PHONE_RE)]).optional(),
    custom_answers: z.record(z.string(), z.union([z.string().max(L.answer), z.boolean()])).default({}),
    /** Potvrzení informace o zpracování osobních údajů (čl. 13 GDPR, CUST-002). */
    gdpr_consent: z.literal(true),
    lang: z.enum(['cs', 'en']),
    /** EVT-040 doprovod, EVT-041 souhlas s focením, EVT-019 kód. */
    guests: z.number().int().min(0).max(GUESTS_MAX).default(0),
    guest_names: z.string().trim().max(500).optional(),
    team_name: z.string().trim().min(2).max(60).optional(),
    photo_consent: z.boolean().optional(),
    newsletter: z.boolean().optional(),
    code: z.string().trim().toUpperCase().regex(CODE_RE).optional().or(z.literal('')),
    /** Tajný token neveřejné akce (EVT-037). */
    token: z.string().max(64).optional(),
    [REGISTRATION_HONEYPOT]: z.string().optional(),
  })
  .strict();

function tooMany(retryAfterSec: number) {
  return NextResponse.json({ error: 'rate_limited' }, { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(retryAfterSec) } });
}

type RpcResult = { ok?: boolean; error?: string; id?: string; status?: RegistrationStatus; ticket_token?: string };

/**
 * Veřejná registrace na akci (EVT-002/003/005/008/038/039, SEC-016, CUST-002).
 * Obrana: viditelný modul i akce (stejná pravidla jako detail akce), jen JSON, limit velikosti, honeypot,
 * rate limit na IP i celkový. Kapacitu hlídá atomicky DB funkce register_for_event() se zámkem řádku akce.
 * Zápis přes service role bez povinného přihlášení je vědomá výjimka z pravidla 7 (jako /api/contact):
 * odpověď obsahuje jen stav a odkaz na vlastní vstupenku.
 */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!SLUG_RE.test(slug) || (await getModuleAccess('events')) !== 'ok') return jsonError('not_found', 404);

  const ip = getClientIp(req.headers) || 'unknown';
  const flood = rateLimit(`register:flood:${ip}`, 20, MINUTE);
  if (!flood.ok) return tooMany(flood.retryAfterSec);

  if (!(req.headers.get('content-type') || '').startsWith('application/json')) return jsonError('invalid_input', 415);
  if (Number(req.headers.get('content-length') || 0) > MAX_BODY) return jsonError('invalid_input', 413);
  const raw = await req.text();
  if (raw.length > MAX_BODY) return jsonError('invalid_input', 413);
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return jsonError('invalid_input', 400);
  }

  // Honeypot: robot dostane „úspěch“, nic se neuloží ani neodešle.
  if ((json as Record<string, unknown> | null)?.[REGISTRATION_HONEYPOT]) return NextResponse.json({ ok: true, status: 'confirmed' }, { headers: NO_STORE_HEADERS });

  const parsed = Body.safeParse(json);
  if (!parsed.success) return jsonError('invalid_input', 400);
  const perIp = rateLimit(`register:${ip}`, 5, 10 * MINUTE);
  if (!perIp.ok) return tooMany(perIp.retryAfterSec);
  const total = rateLimit('register:total', 600, 60 * MINUTE);
  if (!total.ok) return tooMany(total.retryAfterSec);

  const body = parsed.data;
  try {
    const event = await getEvent(slug, body.token ?? null);
    if (!event) return jsonError('not_found', 404);
    // Členská cena a přednostní registrace (EVT-003, EVT-004) pro přihlášený aktivní účet; účet se k registraci připojí (EVT-039).
    const viewer = await optionalUser(req);
    const rules = event.registration_rules;
    const early = memberEarlyAccess(event, !!viewer);
    const window = registrationWindow(event, Date.now(), early);
    if (window === 'disabled') return jsonError('not_found', 404);
    if (window === 'not_yet') return jsonError('registration_not_open', 409);
    if (window === 'closed') return jsonError('registration_closed', 409);
    if (!emailDomainAllowed(body.email, rules.email_domains)) return jsonError('email_domain_not_allowed', 409);
    if (body.guests > (rules.max_guests ?? 0)) return jsonError('too_many_guests', 409);
    // EVT-009: tým = kapitán + jmenovaní členové; název je v rámci akce jedinečný.
    if (rules.team) {
      const members = teamMembers(body.guest_names ?? '');
      if (!body.team_name || members.length !== body.guests || !teamSizeOk(rules.team, body.guests)) return jsonError('team_invalid', 409);
      const { data: taken, error: takenError } = await getServerSupabase()
        .from('event_registrations')
        .select('id')
        .eq('event_id', event.id)
        .neq('status', 'cancelled')
        .ilike('team_name', body.team_name.replace(/[\\%_]/g, '\\$&'))
        .limit(1);
      if (takenError) throw takenError;
      if (taken?.length) return jsonError('team_taken', 409);
    }
    if (rules.require_photo_consent && body.photo_consent !== true) return jsonError('invalid_input', 400);
    if (rules.require_code && !body.code) return jsonError('code_required', 409);

    const answers = validateCustomAnswers(event.custom_fields, body.custom_answers);
    if (!answers) return jsonError('invalid_input', 400);

    const perEmail = rateLimit(`register:email:${body.email.toLowerCase()}`, 5, 60 * MINUTE);
    if (!perEmail.ok) return tooMany(perEmail.retryAfterSec);

    const supabase = getServerSupabase();
    const { data, error } = await supabase.rpc('register_for_event', {
      p_event_id: event.id,
      p_full_name: body.full_name,
      p_email: body.email,
      p_phone: body.phone || null,
      p_custom_answers: answers,
      p_user_id: viewer?.user.id ?? null,
      p_is_member: !!viewer,
      p_lang: body.lang,
      p_bypass_window: false,
      p_guests: body.guests,
      p_photo_consent: rules.require_photo_consent || body.photo_consent !== undefined ? (body.photo_consent ?? null) : null,
      p_code: body.code || null,
      p_guest_names: body.guests > 0 ? body.guest_names || null : null,
    });
    if (error) throw error;
    const result = (data ?? {}) as RpcResult;
    if (result.error) {
      const status = result.error === 'not_found' ? 404 : 409;
      return jsonError(result.error, status);
    }
    if (!result.id || !result.ticket_token || !result.status) throw new Error('register_for_event: neočekávaná odpověď');

    if (rules.team && body.team_name) {
      const { error: teamError } = await supabase.from('event_registrations').update({ team_name: body.team_name }).eq('id', result.id);
      // Souběh na stejný název: přihláška platí, organizátor ji uvidí bez názvu.
      if (teamError) console.error('[events/register] název týmu:', teamError.message);
    }

    const { data: reg, error: regError } = await supabase
      .from('event_registrations')
      .select('full_name, email, status, payment_status, amount_czk, variable_symbol, lang, custom_answers, ticket_token')
      .eq('id', result.id)
      .single();
    if (regError) throw regError;
    const ticketEvent = await loadTicketEvent(event.id);
    const mailed = ticketEvent ? await sendTicketMail('registered', reg, ticketEvent) : false;

    // Dobrovolný odběr novinek (COM-030): jen se zapnutým modulem a vždy s potvrzením e-mailem.
    if (body.newsletter && (await getModuleAccess('newsletter' as SiteModule)) === 'ok') {
      await subscribe({ email: body.email, name: body.full_name, lang: body.lang, source: 'event' }).catch((e) => console.error('[events/register] newsletter:', e instanceof Error ? e.message : e));
    }

    await logSystemAction({ action: 'event_registration.created', targetType: 'event', targetId: event.id, details: { registration_id: result.id, status: result.status, mailed } });
    return NextResponse.json({ ok: true, status: result.status, ticket_token: result.ticket_token, mailed }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[events/register]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
