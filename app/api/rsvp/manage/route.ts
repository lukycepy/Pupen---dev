import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { getClientIp, rateLimit } from '@/lib/rate-limit';
import { moduleApiGuard } from '@/lib/site/modules-server';
import { cleanManageToken } from '@/lib/events/ticketing';
import { isTicketWalletEligible } from '@/lib/tickets/ticket-lookup';
import { getWalletAvailability } from '@/lib/wallet/availability';
import { cancelRegistration, loadByManageToken, manageCapabilities, transferRegistration } from '@/lib/events/manage-registration';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function limited(req: Request) {
  const rl = await rateLimit({ bucket: 'rsvp_manage', key: getClientIp(req) || 'unknown', windowMs: 60_000, max: 20 });
  return rl.ok ? null : NextResponse.json({ ok: false, error: 'RATE_LIMIT' }, { status: 429 });
}

/** GET ?t=<token> – detail registrace a povolené akce (storno / předání). */
export async function GET(req: Request) {
  const blocked = await moduleApiGuard(req, 'ticketing_pro');
  if (blocked) return blocked;
  const rl = await limited(req);
  if (rl) return rl;
  try {
    const token = cleanManageToken(new URL(req.url).searchParams.get('t'));
    const m = await loadByManageToken(getServerSupabase(), token);
    if (!m) return NextResponse.json({ ok: false, error: 'MANAGE_NOT_FOUND' }, { status: 404 });
    const caps = manageCapabilities(m);
    const available = isTicketWalletEligible(m.rsvp.status) ? await getWalletAvailability({ email: m.rsvp.email }) : null;
    const lang = new URL(req.url).searchParams.get('lang') === 'en' ? 'en' : 'cs';
    const walletUrl = (provider: 'apple' | 'google') =>
      available?.[provider] ? `/api/tickets/${m.rsvp.id}/wallet?provider=${provider}&token=${encodeURIComponent(token)}&lang=${lang}` : null;
    return NextResponse.json(
      {
        ok: true,
        wallet: { apple: walletUrl('apple'), google: walletUrl('google') },
        registration: {
          name: m.rsvp.name,
          email: m.rsvp.email,
          status: m.rsvp.status,
          checkedIn: m.rsvp.checked_in,
          attendees: (m.rsvp.attendees || []).map((a) => String(a?.name || '')).filter(Boolean),
          teamName: m.rsvp.team_name,
          plusOneName: m.rsvp.plus_one_name,
          transferCount: m.rsvp.transfer_count || 0,
        },
        event: { id: m.event.id, title: m.event.title, titleEn: m.event.title_en, date: m.event.date, location: m.event.location },
        ...caps,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : 'Error' }, { status: 500 });
  }
}

/** POST { t, action: 'cancel' | 'transfer', name?, email?, lang? } */
export async function POST(req: Request) {
  const ro = await readOnlyGuardResponse(req);
  if (ro) return ro;
  const blocked = await moduleApiGuard(req, 'ticketing_pro');
  if (blocked) return blocked;
  const rl = await limited(req);
  if (rl) return rl;
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const supabase = getServerSupabase();
    const m = await loadByManageToken(supabase, cleanManageToken(body.t));
    if (!m) return NextResponse.json({ ok: false, error: 'MANAGE_NOT_FOUND' }, { status: 404 });
    const caps = manageCapabilities(m);
    const lang = body.lang === 'en' ? 'en' : 'cs';

    if (body.action === 'cancel') {
      if (!caps.canCancel) return NextResponse.json({ ok: false, error: 'CANCEL_NOT_ALLOWED', deadline: caps.deadline }, { status: 409 });
      await cancelRegistration(supabase, m, String(m.rsvp.email || 'self-service'));
      return NextResponse.json({ ok: true, status: 'cancelled' });
    }
    if (body.action === 'transfer') {
      if (!caps.canTransfer) return NextResponse.json({ ok: false, error: 'TRANSFER_NOT_ALLOWED' }, { status: 409 });
      const res = await transferRegistration(supabase, m, { name: String(body.name || ''), email: String(body.email || ''), lang });
      if (!res.ok) return NextResponse.json({ ok: false, error: res.error }, { status: res.error === 'TRANSFER_CONFLICT' ? 409 : 400 });
      // Nový management token dostal nový držitel e-mailem; původnímu odkaz přestal platit.
      return NextResponse.json({ ok: true, status: 'transferred' });
    }
    return NextResponse.json({ ok: false, error: 'BAD_ACTION' }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : 'Error' }, { status: 500 });
  }
}
