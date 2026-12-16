import { NextResponse } from 'next/server';
import { shopOrderToken } from '@/lib/shop-tickets';
import { z } from 'zod';
import { NO_STORE_HEADERS, jsonError } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { getClientIp } from '@/lib/client-ip';
import { createCheckout } from '@/lib/payments';
import { cardEnabled } from '@/lib/payments-server';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({ kind: z.enum(['order', 'registration']), token: z.string().min(20).max(100).regex(/^[\w-]+$/), lang: z.enum(['cs', 'en']) });

/** Založí platbu kartou k objednávce nebo vstupence podle jejich tajného tokenu; částku určuje jen databáze. */
export async function POST(req: Request) {
  try {
    if (!(await cardEnabled())) return jsonError('not_found', 404);
    if (!rateLimit(`pay:${getClientIp(req.headers) ?? 'unknown'}`, 10, 600_000).ok) return jsonError('rate_limited', 429);
    const parsed = schema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid', 400);
    const { kind, token, lang } = parsed.data;
    const db = getServerSupabase();
    const base = `${getPublicBaseUrl()}/${lang}`;

    let target: { id: string; amount: number; label: string; path: string; email?: string } | null = null;
    if (kind === 'order') {
      const { data } = await db.from('shop_orders').select('id, number, total, status, email').eq('token', token).maybeSingle();
      if (data?.status === 'new' && data.total > 0) target = { id: data.id, amount: data.total, label: `Pupen – objednávka ${data.number}`, path: `eshop/objednavka/${token}`, email: data.email || undefined };
    } else {
      const { data } = await db.from('event_registrations').select('id, amount_czk, status, payment_status, event:events!inner(title_cs)').eq('ticket_token', token).maybeSingle();
      const amount = Math.round(Number(data?.amount_czk) || 0);
      if (data && !(await shopOrderToken(data.id)) && data.status === 'pending_payment' && data.payment_status === 'unpaid' && amount > 0) target = { id: data.id, amount, label: `Pupen – ${(data.event as unknown as { title_cs: string }).title_cs}`, path: `vstupenka/${token}` };
    }
    if (!target) return jsonError('conflict', 409);

    const session = await createCheckout({ amountCzk: target.amount, label: target.label, kind, refId: target.id, returnUrl: `${base}/${target.path}`, email: target.email });
    const { error } = await db.from('payments').insert({ session_id: session.id, kind, ref_id: target.id, amount_czk: target.amount });
    if (error) throw error;
    return NextResponse.json({ url: session.url }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[payments/checkout]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
