import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, jsonError, logSystemAction } from '@/lib/auth';
import { getClientIp } from '@/lib/client-ip';
import { EMAIL_RE, SLUG_RE } from '@/lib/content';
import { getEvent, getModuleAccess } from '@/lib/public-content';
import { rateLimit } from '@/lib/rate-limit';
import { PHONE_RE, REGISTRATION_HONEYPOT, REGISTRATION_LIMITS as L, registrationWindow, validateCustomAnswers, type RegistrationStatus } from '@/lib/registrations';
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
    const window = registrationWindow(event);
    if (window === 'disabled') return jsonError('not_found', 404);
    if (window === 'not_yet') return jsonError('registration_not_open', 409);
    if (window === 'closed') return jsonError('registration_closed', 409);

    const answers = validateCustomAnswers(event.custom_fields, body.custom_answers);
    if (!answers) return jsonError('invalid_input', 400);

    // Členská cena (EVT-003) pro přihlášený aktivní účet; registrace se k účtu připojí (EVT-039).
    const viewer = await optionalUser(req);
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
    });
    if (error) throw error;
    const result = (data ?? {}) as RpcResult;
    if (result.error) {
      const status = result.error === 'not_found' ? 404 : 409;
      return jsonError(result.error, status);
    }
    if (!result.id || !result.ticket_token || !result.status) throw new Error('register_for_event: neočekávaná odpověď');

    const { data: reg, error: regError } = await supabase
      .from('event_registrations')
      .select('full_name, email, status, payment_status, amount_czk, variable_symbol, lang, custom_answers, ticket_token')
      .eq('id', result.id)
      .single();
    if (regError) throw regError;
    const ticketEvent = await loadTicketEvent(event.id);
    const mailed = ticketEvent ? await sendTicketMail('registered', reg, ticketEvent) : false;

    await logSystemAction({ action: 'event_registration.created', targetType: 'event', targetId: event.id, details: { registration_id: result.id, status: result.status, mailed } });
    return NextResponse.json({ ok: true, status: result.status, ticket_token: result.ticket_token, mailed }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[events/register]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
