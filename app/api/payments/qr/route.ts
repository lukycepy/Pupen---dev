import { getClientIp, rateLimit } from '@/lib/rate-limit';
import { buildAssociationSpd, renderQrPng, renderQrSvg } from '@/lib/payments/qr';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/payments/qr?am=450.00&vs=2612345678&msg=Ples&format=svg|png&size=240
 *
 * Vykreslí QR platbu (SPD 1.0) vždy na účet spolku z `payment_settings` – endpoint tak nejde
 * zneužít k vytváření QR plateb na cizí účty. Používá ho web, členská sekce i e-maily
 * (náhrada dřívějšího externího api.qrserver.com, které dostávalo platební údaje třetí straně).
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const ip = getClientIp(req);
  const rl = await rateLimit({ bucket: 'payment_qr', key: ip || 'unknown', windowMs: 60_000, max: 120 });
  if (!rl.ok) return new Response('Too many requests', { status: 429, headers: { 'retry-after': '60' } });

  const amRaw = url.searchParams.get('am');
  const amount = amRaw ? Number(amRaw.replace(',', '.')) : null;
  if (amRaw && (amount == null || !Number.isFinite(amount) || amount <= 0)) {
    return Response.json({ error: 'INVALID_AMOUNT' }, { status: 400 });
  }
  const vs = (url.searchParams.get('vs') || '').replace(/\D/g, '').slice(0, 16);
  const message = (url.searchParams.get('msg') || '').slice(0, 120);
  const format = url.searchParams.get('format') === 'png' ? 'png' : 'svg';
  const size = Math.min(600, Math.max(120, Number(url.searchParams.get('size') || 240) || 240));

  const res = await buildAssociationSpd({ amount, vs, message, currency: 'CZK' });
  if (!res.ok) {
    const status = res.error === 'NOT_CONFIGURED' || res.error === 'INVALID_ACCOUNT' ? 503 : 400;
    return Response.json({ error: res.error }, { status });
  }

  const headers = {
    'cache-control': 'public, max-age=300',
    'x-content-type-options': 'nosniff',
  };
  if (format === 'png') {
    const png = await renderQrPng(res.spd, size);
    return new Response(new Uint8Array(png), { headers: { ...headers, 'content-type': 'image/png' } });
  }
  const svg = await renderQrSvg(res.spd, size);
  return new Response(svg, { headers: { ...headers, 'content-type': 'image/svg+xml; charset=utf-8' } });
}
