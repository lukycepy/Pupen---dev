import { createHash, randomInt } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireUser } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { fmt } from '@/lib/format';
import { getDictionary } from '@/lib/get-dictionary';
import { isCzuEmail } from '@/lib/integrations';
import { activeIntegrations } from '@/lib/integrations-server';
import { sendMail } from '@/lib/mailer';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const hash = (userId: string, code: string) => createHash('sha256').update(`${userId}:${code}`).digest('hex');

/** Ověření studentského e-mailu jednorázovým kódem (INT-006). Žádné univerzitní přihlášení. */
export async function GET(req: Request) {
  try {
    const ctx = await requireUser(req);
    if (!(await activeIntegrations()).czu_verification) return NextResponse.json({ enabled: false }, { headers: NO_STORE_HEADERS });
    const { data, error } = await getServerSupabase().from('profiles').select('czu_email, czu_verified_at').eq('id', ctx.user.id).maybeSingle();
    if (error) throw error;
    return NextResponse.json({ enabled: true, ...data }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'me/czu');
  }
}

const schema = z.union([
  z.object({ email: z.string().trim().toLowerCase().email().max(200), lang: z.enum(['cs', 'en']) }),
  z.object({ code: z.string().regex(/^\d{6}$/) }),
]);

export async function POST(req: Request) {
  try {
    const ctx = await requireUser(req);
    const parsed = schema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid', 400);
    if (!(await activeIntegrations()).czu_verification) return jsonError('not_found', 404);
    const db = getServerSupabase();
    const id = ctx.user.id;
    if ('email' in parsed.data) {
      const { email, lang } = parsed.data;
      if (!isCzuEmail(email)) return jsonError('invalid', 400);
      if (!rateLimit(`czu:${id}`, 3, 3_600_000).ok || !rateLimit(`czu:${email}`, 3, 3_600_000).ok) return jsonError('rate_limited', 429);
      const code = String(randomInt(1_000_000)).padStart(6, '0');
      const { error } = await db.from('czu_verifications').upsert({ user_id: id, email, code_hash: hash(id, code), expires_at: new Date(Date.now() + 15 * 60_000).toISOString(), attempts: 0 });
      if (error) throw error;
      const t = (await getDictionary(lang)).integrationsPage.czu;
      await sendMail({ to: [email], allowDirect: true, subject: t.mailSubject, text: fmt(t.mailText, { code }) });
    } else {
      const { data: row } = await db.from('czu_verifications').select('email, code_hash, expires_at, attempts').eq('user_id', id).maybeSingle();
      if (!row || Date.parse(row.expires_at as string) < Date.now() || (row.attempts as number) >= 5) return jsonError('expired', 410);
      await db.from('czu_verifications').update({ attempts: (row.attempts as number) + 1 }).eq('user_id', id);
      if (row.code_hash !== hash(id, parsed.data.code)) return jsonError('invalid', 400);
      const { error } = await db.from('profiles').update({ czu_email: row.email, czu_verified_at: new Date().toISOString() }).eq('id', id);
      if (error) return jsonError(error.code === '23505' ? 'conflict' : 'server_error', error.code === '23505' ? 409 : 500);
      await db.from('czu_verifications').delete().eq('user_id', id);
    }
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'me/czu');
  }
}
