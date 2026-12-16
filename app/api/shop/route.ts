import { NextResponse } from 'next/server';
import { addTickets, cartEvents } from '@/lib/shop-tickets';
import { z } from 'zod';
import { NO_STORE_HEADERS, jsonError } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { getClientIp } from '@/lib/client-ip';
import { rateLimit } from '@/lib/rate-limit';
import { loadOrders, loadShopConfig, mailOrder, shopErrorCode } from '@/lib/shop-server';
import { fmt } from '@/lib/format';
import { sendMail } from '@/lib/mailer';
import { getServerSupabase } from '@/lib/supabase-server';
import { shopVisitor } from './guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PUBLIC_PRODUCT = 'id, slug, category, name_cs, name_en, description_cs, description_en, size_guide_cs, size_guide_en, price_czk, member_price_czk, images, labels, members_only, preorder_wave, preorder_until, limited_until, related, bundle_items';

/**
 * Katalog e-shopu. Vědomá výjimka z pravidla 7: service role bez přihlášení, ven jdou jen veřejné sloupce
 * produktů a dostupnost variant (nikdy cesta k digitálnímu souboru ani IBAN).
 */
export async function GET(req: Request) {
  if (!rateLimit(`shop:${getClientIp(req.headers) ?? 'unknown'}`, 120, 60_000).ok) return jsonError('rate_limited', 429);
  try {
    const visitor = await shopVisitor(req);
    if (!visitor) return jsonError('not_found', 404);
    const db = getServerSupabase();
    const config = await loadShopConfig();
    const [products, variants, designs, votes] = await Promise.all([
      db.from('shop_products').select(PUBLIC_PRODUCT).eq('active', true).order('created_at', { ascending: false }).limit(200),
      db.from('shop_variants').select('id, product_id, label, inv_item_id, stock, sort').eq('active', true).order('sort').limit(2000),
      db.from('shop_designs').select('id, title, image').eq('active', true),
      db.from('shop_design_votes').select('design_id, user_id').limit(20000),
    ]);
    for (const r of [products, variants, designs, votes]) if (r.error) throw r.error;
    const linked = await Promise.all(
      (variants.data ?? []).map(async (v) => {
        const stock = v.inv_item_id ? Number((await db.rpc('shop_stock', { p_variant: v.id })).data ?? 0) : Number(v.stock);
        return { id: v.id, product_id: v.product_id, label: v.label, stock };
      }),
    );
    return NextResponse.json(
      {
        open: config.open,
        closed_cs: config.closed_cs,
        closed_en: config.closed_en,
        pickup_location: config.pickup_location,
        pickup_slots: config.pickup_slots,
        isMember: visitor.isMember,
        products: products.data,
        events: await cartEvents(),
        variants: linked,
        designs: (designs.data ?? []).map((d) => ({ ...d, votes: (votes.data ?? []).filter((v) => v.design_id === d.id).length, mine: (votes.data ?? []).some((v) => v.design_id === d.id && v.user_id === visitor.ctx?.user.id) })),
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    console.error('[shop]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}

const code = z.string().trim().max(30).optional();
const Body = z
  .object({
    name: z.string().trim().min(2).max(120),
    email: z.string().trim().email().max(200),
    payment: z.enum(['qr', 'cash']),
    note: z.string().trim().max(500).optional(),
    pickup_slot: z.string().trim().max(120).optional(),
    tip: z.number().int().min(0).max(10000),
    coupon: code,
    voucher: code,
    terms: z.literal(true),
    website: z.string().max(0).optional(),
    tickets: z.array(uuidSchema).max(5).optional(),
    lang: z.enum(['cs', 'en']).optional(),
    items: z
      .array(z.object({ product_id: uuidSchema, qty: z.number().int().min(1).max(100), variants: z.array(uuidSchema).max(10), amount: z.number().int().min(100).max(5000).optional(), recipient: z.string().trim().max(120).optional(), message: z.string().trim().max(500).optional() }).strict())
      .min(1)
      .max(40),
  })
  .strict();

/** Nová objednávka i bez registrace (SHP-023). Ceny a sklad počítá databáze. */
export async function POST(req: Request) {
  if (!rateLimit(`shop-order:${getClientIp(req.headers) ?? 'unknown'}`, 8, 60 * 60_000).ok) return jsonError('rate_limited', 429);
  try {
    const visitor = await shopVisitor(req);
    if (!visitor) return jsonError('not_found', 404);
    const config = await loadShopConfig();
    if (!config.open) return jsonError('shop_closed', 409);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const { terms: _terms, website: _website, tickets = [], lang = 'cs', ...order } = parsed.data;
    void _terms;
    void _website;
    const db = getServerSupabase();
    const { data: id, error } = await db.rpc('shop_create_order', { p_order: { ...order, channel: 'web', user_id: visitor.ctx?.user.id ?? '', is_member: visitor.isMember } });
    if (error) {
      const known = shopErrorCode(error.message);
      if (known) return jsonError(known, 409);
      throw error;
    }
    // Vstupenky se připojí dřív, než odejde e-mail s částkou k zaplacení.
    const missed = await addTickets({ id: id as string, name: order.name, email: order.email }, tickets, { userId: visitor.ctx?.user.id ?? null, isMember: visitor.isMember }, lang);
    const [created] = await loadOrders({ id: id as string });
    await mailOrder(created, 'created');
    if (config.admin_emails.length) {
      const { shopPage } = await (await import('@/lib/get-dictionary')).getDictionary('cs');
      await sendMail({ to: config.admin_emails, subject: fmt(shopPage.mail.adminSubject, { number: created.number }), text: fmt(shopPage.mail.total, { total: created.total, number: created.number }) }).catch((e) => console.error('[shop] e-mail správci:', e instanceof Error ? e.message : e));
    }
    return NextResponse.json({ token: created.token, missed }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[shop]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
