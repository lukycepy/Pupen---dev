import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { jsonError } from '@/lib/auth';
import { getClientIp } from '@/lib/client-ip';
import { SLUG_RE } from '@/lib/content';
import { FEEDBACK_COOKIE, feedbackKey, newFeedbackToken } from '@/lib/feedback-server';
import { getArticle, getModuleAccess } from '@/lib/public-content';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const bodySchema = z.object({ slug: z.string().regex(SLUG_RE).max(120), helpful: z.boolean() }).strict();

/** WEB-040: jeden hlas na zařízení a článek (změna názoru přepíše). Jen viditelné články viditelného modulu. */
export async function POST(req: Request) {
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return jsonError('invalid_input', 400);
  if ((await getModuleAccess('news')) !== 'ok') return jsonError('not_found', 404);
  if (!rateLimit(`feedback:${getClientIp(req.headers) ?? 'unknown'}`, 30, 3_600_000).ok) return jsonError('rate_limited', 429);
  try {
    const article = await getArticle(parsed.data.slug);
    if (!article) return jsonError('not_found', 404);
    const store = await cookies();
    const existing = store.get(FEEDBACK_COOKIE)?.value;
    const token = existing && /^[0-9a-f]{64}$/.test(existing) ? existing : newFeedbackToken();
    const key = feedbackKey(article.id, token);
    if (!key) return jsonError('not_configured', 503);
    const { error } = await getServerSupabase().from('article_feedback').upsert({ article_id: article.id, voter_key: key, helpful: parsed.data.helpful }, { onConflict: 'article_id,voter_key' });
    if (error) throw error;
    const res = NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
    if (token !== existing) res.cookies.set(FEEDBACK_COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 365 * 86_400 });
    return res;
  } catch (error) {
    console.error('[feedback/article]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
