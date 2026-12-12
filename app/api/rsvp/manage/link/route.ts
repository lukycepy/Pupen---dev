import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { moduleApiGuard } from '@/lib/site/modules-server';
import { normalizeTicketToken } from '@/lib/tickets/token';
import { buildManageUrl, loadEventTicketing, rotateManageToken } from '@/lib/events/ticketing';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST { qrToken, lang } – přihlášený uživatel si pro svou vstupenku vygeneruje odkaz správy
 * (storno / předání). Token se ukládá jen jako hash, proto se při každém vyžádání vytvoří nový.
 */
/** GET ?qrToken= – jen zjistí, zda má smysl tlačítko „Spravovat registraci“ zobrazit (token se nemění). */
export async function GET(req: Request) {
  const blocked = await moduleApiGuard(req, 'ticketing_pro');
  if (blocked) return NextResponse.json({ ok: true, available: false });
  try {
    const user = await requireUser(req);
    const token = normalizeTicketToken(new URL(req.url).searchParams.get('qrToken'));
    if (!token || !user.email) return NextResponse.json({ ok: true, available: false });
    const supabase = getServerSupabase();
    const r = await supabase.from('rsvp').select('event_id, email, status').or(`qr_token.eq.${token},qr_code.eq.${token}`).maybeSingle();
    if (r.error || !r.data || String(r.data.email || '').toLowerCase() !== user.email.toLowerCase() || r.data.status === 'cancelled') {
      return NextResponse.json({ ok: true, available: false });
    }
    const s = await loadEventTicketing(supabase, r.data.event_id);
    return NextResponse.json({ ok: true, available: s.self_cancel_enabled || s.self_transfer_enabled });
  } catch {
    return NextResponse.json({ ok: true, available: false });
  }
}

export async function POST(req: Request) {
  const ro = await readOnlyGuardResponse(req);
  if (ro) return ro;
  const blocked = await moduleApiGuard(req, 'ticketing_pro');
  if (blocked) return blocked;
  try {
    const user = await requireUser(req);
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const token = normalizeTicketToken(body.qrToken);
    if (!token || !user.email) return NextResponse.json({ ok: false, error: 'BAD_INPUT' }, { status: 400 });
    const supabase = getServerSupabase();
    const r = await supabase.from('rsvp').select('id, event_id, email, status').or(`qr_token.eq.${token},qr_code.eq.${token}`).maybeSingle();
    if (r.error || !r.data || String(r.data.email || '').toLowerCase() !== user.email.toLowerCase()) {
      return NextResponse.json({ ok: false, error: 'NOT_FOUND' }, { status: 404 });
    }
    const s = await loadEventTicketing(supabase, r.data.event_id);
    if (!s.self_cancel_enabled && !s.self_transfer_enabled) return NextResponse.json({ ok: true, url: null });
    const manage = await rotateManageToken(supabase, r.data.id);
    return NextResponse.json({ ok: true, url: buildManageUrl(manage, body.lang === 'en' ? 'en' : 'cs') });
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Error';
    return NextResponse.json({ ok: false, error: msg }, { status: msg === 'Unauthorized' ? 401 : msg === 'Forbidden' ? 403 : 500 });
  }
}
