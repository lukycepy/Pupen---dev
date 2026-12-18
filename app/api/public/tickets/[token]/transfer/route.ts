import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, jsonError, logSystemAction } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { getClientIp } from '@/lib/client-ip';
import { EMAIL_RE } from '@/lib/content';
import { canTransfer } from '@/lib/event-extras';
import { loadEventExtrasAdmin } from '@/lib/event-extras-server';
import { getModuleAccess } from '@/lib/public-content';
import { rateLimit } from '@/lib/rate-limit';
import { REGISTRATION_LIMITS as L, TICKET_TOKEN_RE, emailDomainAllowed } from '@/lib/registrations';
import { getTicketByToken, sendTicketMail } from '@/lib/registrations-server';
import { sendMail } from '@/lib/mailer';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z
  .object({
    full_name: z.string().trim().min(L.nameMin).max(L.name),
    email: z.string().trim().max(L.email).regex(EMAIL_RE),
    /** Původní držitel potvrzuje, že nový držitel s předáním souhlasí. */
    agreed: z.literal(true),
  })
  .strict();

/**
 * Předání vstupenky jinému člověku (EVT-047) přes tajný odkaz: registrace dostane nové jméno, e-mail a NOVÝ tajný
 * odkaz (starý přestane platit) a odpojí se od účtu. Nový držitel ho dostane e-mailem; původnímu se nevrací.
 */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!TICKET_TOKEN_RE.test(token) || (await getModuleAccess('events')) !== 'ok') return jsonError('not_found', 404);
  if (!(req.headers.get('content-type') || '').startsWith('application/json')) return jsonError('invalid_input', 415);
  if (!rateLimit(`ticket-transfer:${getClientIp(req.headers) ?? 'unknown'}`, 5, 10 * 60_000).ok) return jsonError('rate_limited', 429);
  const parsed = Body.safeParse(await readJson(req));
  if (!parsed.success) return jsonError('invalid_input', 400);

  try {
    const ticket = await getTicketByToken(token);
    if (!ticket) return jsonError('not_found', 404);
    if (!canTransfer(ticket, await loadEventExtrasAdmin(ticket.event.id))) return jsonError('transfer_not_allowed', 409);
    if (!emailDomainAllowed(parsed.data.email, ticket.event.registration_rules.email_domains)) return jsonError('email_domain', 409);

    const oldEmail = ((await getServerSupabase().from('event_registrations').select('email').eq('id', ticket.id).maybeSingle()).data?.email as string | undefined) ?? '';
    const newToken = randomBytes(32).toString('base64url');
    const { data, error } = await getServerSupabase()
      .from('event_registrations')
      .update({ full_name: parsed.data.full_name, email: parsed.data.email, phone: null, user_id: null, custom_answers: {}, ticket_token: newToken })
      .eq('id', ticket.id)
      .eq('ticket_token', token)
      .is('checked_in_at', null)
      .select('full_name, email, status, payment_status, amount_czk, variable_symbol, lang, custom_answers, ticket_token')
      .maybeSingle();
    if (error) {
      if (error.code === '23505') return jsonError('already_registered', 409);
      throw error;
    }
    if (!data) return jsonError('transfer_not_allowed', 409);
    const mailed = await sendTicketMail('registered', data, ticket.event);
    // Původní držitel dostane potvrzení, že vstupenka přešla na jiného (jeho odkaz už neplatí).
    if (oldEmail && oldEmail !== parsed.data.email && oldEmail !== 'anonymized@local') {
      await sendMail({ to: [oldEmail], allowDirect: true, retry: true, subject: `Pupen: vstupenka byla předána (${ticket.event.title_cs})`.slice(0, 200), text: `Vaše vstupenka na akci ${ticket.event.title_cs} byla předána jinému držiteli (${parsed.data.full_name}). Váš původní odkaz a QR kód už neplatí.\n\nPokud jste předání neprováděli, napište nám na info@pupen.org.\n\nStudentský spolek Pupen, z.s.` }).catch(() => {});
    }
    await logSystemAction({ action: 'event_registration.transferred', targetType: 'event', targetId: ticket.event.id, details: { registration_id: ticket.id, mailed } });
    // Nový odkaz se vrací jen tehdy, když ho nejde doručit e-mailem (aby ho původní držitel mohl předat sám).
    return NextResponse.json({ ok: true, mailed, token: mailed ? null : newToken }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[tickets/transfer]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
