import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabase-server';
import { getClientIp, rateLimit } from '@/lib/rate-limit';
import { loadMemberCard, verifyMemberToken } from '@/lib/wallet/member-card';
import { escapeHtml } from '@/lib/events/ticketing';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET ?token= – ověření členství z QR členské karty (jméno, stav, platnost; bez e-mailu). */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'cs';
  const rl = await rateLimit({ bucket: 'member_card_verify', key: getClientIp(req) || 'unknown', windowMs: 60_000, max: 30 });
  if (!rl.ok) return NextResponse.json({ ok: false, error: 'RATE_LIMIT' }, { status: 429 });
  const userId = verifyMemberToken(String(url.searchParams.get('token') || ''));
  const card = userId ? await loadMemberCard(getServerSupabase(), userId, lang) : null;
  const result = card ? { valid: card.active, name: card.name, memberNo: card.memberNo, validUntil: card.validUntil, status: card.statusLabel[lang] } : { valid: false };
  if (!(req.headers.get('accept') || '').includes('text/html')) return NextResponse.json({ ok: true, ...result }, { headers: { 'Cache-Control': 'no-store' } });
  const en = lang === 'en';
  const color = result.valid ? '#15803d' : '#b91c1c';
  const title = result.valid ? (en ? 'Valid membership' : 'Platné členství') : en ? 'Membership not valid' : 'Členství není platné';
  const html = `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;font-family:Arial,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;background:Canvas;color:CanvasText;">
<div style="border:4px solid ${color};border-radius:24px;padding:28px;max-width:420px;text-align:center;">
<div style="font-size:26px;font-weight:900;color:${color};">${escapeHtml(title)}</div>
${card ? `<div style="font-size:22px;font-weight:800;margin-top:12px;">${escapeHtml(card.name)}</div><div style="margin-top:6px;">${escapeHtml(card.memberNo ? `#${card.memberNo}` : '')}</div><div style="margin-top:6px;">${escapeHtml(card.validUntil ? `${en ? 'Valid until' : 'Platnost do'} ${new Date(card.validUntil).toLocaleDateString(en ? 'en-GB' : 'cs-CZ')}` : '')}</div>` : ''}
<div style="margin-top:16px;font-size:12px;opacity:.75;">Studentský spolek Pupen, z.s.</div></div></body></html>`;
  return new NextResponse(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}
