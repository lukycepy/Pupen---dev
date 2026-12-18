import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, jsonError, logSystemAction } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { getClientIp } from '@/lib/client-ip';
import { EMAIL_RE } from '@/lib/content';
import { sendMail } from '@/lib/mailer';
import { rateLimit } from '@/lib/rate-limit';
import { REGISTRATION_LIMITS as L } from '@/lib/registrations';
import { getTicketByToken, sendTicketMail } from '@/lib/registrations-server';
import { getServerSupabase } from '@/lib/supabase-server';
import { findTransfer } from '@/lib/ticket-transfer-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ full_name: z.string().trim().min(L.nameMin).max(L.name), email: z.string().trim().max(L.email).regex(EMAIL_RE), agreed: z.literal(true) }).strict();

/**
 * Přijetí převedené vstupenky podle jednorázového kódu: registrace dostane nové jméno, e-mail a NOVÝ tajný odkaz (a QR),
 * starý přestane platit, převod se uzavře. Původní držitel dostane potvrzení.
 */
export async function POST(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!(req.headers.get('content-type') || '').startsWith('application/json')) return jsonError('invalid_input', 415);
  if (!rateLimit(`transfer-accept:${getClientIp(req.headers) ?? 'unknown'}`, 8, 10 * 60_000).ok) return jsonError('rate_limited', 429);
  const parsed = Body.safeParse(await readJson(req));
  if (!parsed.success) return jsonError('invalid_input', 400);
  try {
    const transfer = await findTransfer(code);
    if (!transfer) return jsonError('not_found', 404);
    const reg = transfer.registration;
    if (reg.status === 'cancelled' || reg.checked_in_at || Date.parse(reg.event.starts_at) <= Date.now()) return jsonError('transfer_not_allowed', 409);
    const db = getServerSupabase();
    // Převod se uzavře atomicky; kdo to stihne první, vyhrává.
    const { data: claimed } = await db.from('ticket_transfers').update({ status: 'accepted' }).eq('id', transfer.id).eq('status', 'pending').select('id').maybeSingle();
    if (!claimed) return jsonError('not_found', 404);
    const newToken = randomBytes(32).toString('base64url');
    const { data, error } = await db
      .from('event_registrations')
      .update({ full_name: parsed.data.full_name, email: parsed.data.email, phone: null, user_id: null, custom_answers: {}, ticket_token: newToken })
      .eq('id', reg.id)
      .is('checked_in_at', null)
      .neq('status', 'cancelled')
      .select('full_name, email, status, payment_status, amount_czk, variable_symbol, lang, custom_answers, ticket_token')
      .maybeSingle();
    if (error || !data) {
      await db.from('ticket_transfers').update({ status: 'pending' }).eq('id', transfer.id);
      return error?.code === '23505' ? jsonError('already_registered', 409) : jsonError('transfer_not_allowed', 409);
    }
    const ticket = await getTicketByToken(newToken);
    const mailed = ticket ? await sendTicketMail('registered', data, ticket.event) : false;
    if (reg.email && reg.email !== parsed.data.email && reg.email !== 'anonymized@local') {
      await sendMail({ to: [reg.email], allowDirect: true, retry: true, subject: `Pupen: vstupenka byla převedena (${reg.event.title_cs})`.slice(0, 200), text: `Vaše vstupenka na akci ${reg.event.title_cs} byla převedena na jiného držitele. Původní odkaz a QR už neplatí.\n\nStudentský spolek Pupen, z.s.` }).catch(() => {});
    }
    await logSystemAction({ action: 'event_registration.transferred', targetType: 'event', targetId: reg.event.id, details: { registration_id: reg.id, via: 'link', mailed } });
    return NextResponse.json({ ok: true, mailed, token: mailed ? null : newToken }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[transfers/accept]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
