import { NextResponse } from 'next/server';
import { createHash, randomInt } from 'node:crypto';
import { requireMember } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { rateLimit } from '@/lib/rate-limit';
import { routeError } from '@/lib/http/route-error';
import { getMailerWithSettings, getSenderFromSettings } from '@/lib/email/mailer';
import { sendMailWithQueueFallback } from '@/lib/email/queue';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CZU_RE = /^[a-z0-9._%+-]+@([a-z0-9-]+\.)*czu\.cz$/i;
const hash = (userId: string, code: string) => createHash('sha256').update(`${userId}:${code}`).digest('hex');

export async function GET(req: Request) {
  try {
    const { user } = await requireMember(req);
    const r = await getServerSupabase().from('profiles').select('czu_email, czu_email_verified_at').eq('id', user.id).maybeSingle();
    if (r.error) throw r.error;
    return NextResponse.json({ ok: true, email: r.data?.czu_email || null, verifiedAt: r.data?.czu_email_verified_at || null });
  } catch (e) {
    return routeError(e);
  }
}

/** POST { action:'send', email } → pošle 6místný kód; { action:'verify', code } → ověří. */
export async function POST(req: Request) {
  try {
    const { user } = await requireMember(req);
    const ro = await readOnlyGuardResponse(req);
    if (ro) return ro;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const supabase = getServerSupabase();

    if (body.action === 'send') {
      const email = String(body.email || '').trim().toLowerCase();
      if (!CZU_RE.test(email) || email.length > 120) return NextResponse.json({ error: 'INVALID_CZU_EMAIL' }, { status: 400 });
      const rl = await rateLimit({ bucket: 'czu_email_send', key: user.id, windowMs: 3600_000, max: 5 });
      if (!rl.ok) return NextResponse.json({ error: 'TOO_MANY_REQUESTS' }, { status: 429 });
      const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
      const ins = await supabase.from('czu_email_verifications').insert([{ user_id: user.id, email, code_hash: hash(user.id, code), expires_at: new Date(Date.now() + 15 * 60_000).toISOString() }]);
      if (ins.error) throw ins.error;
      const transporter = await getMailerWithSettings();
      const from = await getSenderFromSettings('security');
      await sendMailWithQueueFallback({
        transporter,
        supabase,
        meta: { kind: 'czu_email_verification' },
        message: {
          from,
          to: email,
          subject: 'Pupen: ověřovací kód studentského e-mailu',
          html: `<div style="font-family:sans-serif;color:#1c1917"><h2>Ověření studentského e-mailu ČZU</h2><p>Váš kód (platí 15 minut):</p><p style="font-size:28px;font-weight:800;letter-spacing:6px">${code}</p><p style="font-size:12px;color:#78716c">Pokud jste o ověření nežádali, e-mail ignorujte.</p></div>`,
        },
      });
      return NextResponse.json({ ok: true });
    }

    if (body.action === 'verify') {
      const code = String(body.code || '').replace(/\D/g, '').slice(0, 6);
      if (code.length !== 6) return NextResponse.json({ error: 'INVALID_CODE' }, { status: 400 });
      const cur = await supabase.from('czu_email_verifications').select('id, email, code_hash, attempts, expires_at').eq('user_id', user.id).is('verified_at', null).order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (cur.error) throw cur.error;
      if (!cur.data || Date.parse(cur.data.expires_at) < Date.now() || cur.data.attempts >= 5) return NextResponse.json({ error: 'CODE_EXPIRED' }, { status: 400 });
      if (cur.data.code_hash !== hash(user.id, code)) {
        await supabase.from('czu_email_verifications').update({ attempts: cur.data.attempts + 1 }).eq('id', cur.data.id);
        return NextResponse.json({ error: 'INVALID_CODE' }, { status: 400 });
      }
      const now = new Date().toISOString();
      await supabase.from('czu_email_verifications').update({ verified_at: now }).eq('id', cur.data.id);
      const upd = await supabase.from('profiles').update({ czu_email: cur.data.email, czu_email_verified_at: now }).eq('id', user.id);
      if (upd.error) throw upd.error;
      return NextResponse.json({ ok: true, verifiedAt: now, email: cur.data.email });
    }
    return NextResponse.json({ error: 'INVALID_ACTION' }, { status: 400 });
  } catch (e) {
    return routeError(e);
  }
}
