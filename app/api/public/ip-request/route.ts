import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, jsonError, logSystemAction } from '@/lib/auth';
import { BLOCK_PAGE_HONEYPOT, BLOCK_PAGE_LIMITS as L, type BlockPageSettings } from '@/lib/block-page';
import { loadBlockPageConfig } from '@/lib/block-page-server';
import { getClientIp, isValidIpOrCidr } from '@/lib/client-ip';
import { buildIpRequestMail, maskIp } from '@/lib/ip-request-mail';
import { saveIpAccessRequest } from '@/lib/ip-requests-server';
import { mailMode, sendMail } from '@/lib/mailer';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { rateLimit } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const HOUR_MS = 60 * 60 * 1000;
const MAX_BODY = 4096;
const PER_IP_PER_HOUR = 2;
// Pojistka proti zahlcení schránky při střídání adres (typicky IPv6).
const TOTAL_PER_HOUR = 30;

const Body = z
  .object({
    requester_name: z.string().trim().min(L.requesterNameMin).max(L.requesterName),
    requester_contact: z.string().trim().max(L.requesterContact).default(''),
    reason: z.string().trim().max(L.reason).default(''),
    lang: z.enum(['cs', 'en']),
    [BLOCK_PAGE_HONEYPOT]: z.string().optional(),
  })
  .strict();

const ok = () => NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });

function tooMany(retryAfterSec: number) {
  return NextResponse.json({ error: 'rate_limited' }, { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(retryAfterSec) } });
}

/**
 * Veřejná žádost o přidání IP na whitelist sandboxu. Proxy ji pustí i ze zablokované adresy,
 * ale jen se zapnutým `allow_ip_request` (CUST-001). Obrana: rate limit, honeypot, Zod, jen JSON
 * (cizí web ho bez CORS neodešle).
 */
export async function POST(req: Request) {
  let config: BlockPageSettings;
  try {
    config = await loadBlockPageConfig();
  } catch (error) {
    console.error('[ip-request] Načtení konfigurace selhalo:', error instanceof Error ? error.message : error);
    return jsonError('unavailable', 503);
  }
  if (!config.allow_ip_request) return jsonError('request_disabled', 403);

  const ip = getClientIp(req.headers);
  if (!ip || ip.includes('/') || !isValidIpOrCidr(ip)) return jsonError('unknown_ip', 400);
  const flood = rateLimit(`ip-request:flood:${ip}`, 20, 60_000);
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

  // Honeypot: robot dostane úspěch, ale nic se neodešle ani nezapočítá.
  if ((json as Record<string, unknown> | null)?.[BLOCK_PAGE_HONEYPOT]) return ok();

  const parsed = Body.safeParse(json);
  if (!parsed.success) return jsonError('invalid_input', 400);
  if (mailMode() === 'none') {
    console.error('[ip-request] Chybí SMTP_HOST i EMAIL_FROM, žádost nelze odeslat.');
    return jsonError('unavailable', 503);
  }

  // Limity se počítají až po validaci, aby překlep nesebral pokus.
  const perIp = rateLimit(`ip-request:${ip}`, PER_IP_PER_HOUR, HOUR_MS);
  if (!perIp.ok) return tooMany(perIp.retryAfterSec);
  const total = rateLimit('ip-request:total', TOTAL_PER_HOUR, HOUR_MS);
  if (!total.ok) return tooMany(total.retryAfterSec);

  const { requester_name, requester_contact, reason, lang } = parsed.data;
  // Žádost se uloží i při selhání e-mailu, aby ji správce našel v Admin → Nastavení.
  let stored = false;
  try {
    stored = await saveIpAccessRequest({ ip, name: requester_name, contact: requester_contact, reason });
  } catch (error) {
    console.error('[ip-request] Uložení žádosti selhalo:', error instanceof Error ? error.message : error);
  }
  let delivered = false;
  try {
    await sendMail({
      // Bez vyplněného odesílatele použije mailer EMAIL_FROM.
      from: config.request_from_email ? { name: 'Pupen Sandbox', address: config.request_from_email } : undefined,
      to: [config.request_recipient_email],
      allowDirect: true,
      ...buildIpRequestMail({
        ip,
        name: requester_name,
        contact: requester_contact,
        reason,
        lang,
        userAgent: req.headers.get('user-agent') || '',
        adminUrl: `${getPublicBaseUrl()}/cs/admin`,
        at: new Date(),
      }),
    });
    delivered = true;
  } catch (error) {
    console.error('[ip-request] Odeslání e-mailu selhalo:', error instanceof Error ? error.message : error);
  }

  await logSystemAction({
    action: 'sandbox.ip_access_requested',
    targetType: 'sandbox_ip_whitelist',
    details: { ip_network: maskIp(ip), lang, has_contact: !!requester_contact, has_reason: !!reason, delivered, stored },
  });

  return delivered || stored ? ok() : jsonError('unavailable', 502);
}
