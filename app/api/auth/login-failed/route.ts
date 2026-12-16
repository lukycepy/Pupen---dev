import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, jsonError } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { getClientIp } from '@/lib/client-ip';
import { rateLimit } from '@/lib/rate-limit';
import { recordFailedLogin } from '@/lib/security-events-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Hlášení neúspěšného přihlášení z prohlížeče (SEC-028, AUT-039). Přihlášení e-mailem jde přímo do Supabase Auth,
 * server o neúspěchu neví, proto ho formulář oznámí sem. Bez přihlášení; limit 30 hlášení / 10 min na IP.
 * Ukládají se jen HMAC otisky, nikdy heslo ani čitelný e-mail či IP.
 */
export async function POST(req: Request) {
  const ip = getClientIp(req.headers);
  if (!rateLimit(`login-failed:${ip ?? 'unknown'}`, 30, 10 * 60 * 1000).ok) return jsonError('rate_limited', 429);
  const parsed = z.object({ identifier: z.string().trim().min(1).max(254) }).strict().safeParse(await readJson(req));
  if (!parsed.success) return jsonError('invalid_input', 400);
  await recordFailedLogin(parsed.data.identifier, ip);
  return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
}
