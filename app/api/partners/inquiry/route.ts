import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { guardPublicJsonPost } from '@/lib/public-post-guard';
import { moduleApiGuard } from '@/lib/site/modules-server';
import { getServerSupabase } from '@/lib/supabase-server';
import { createNotifications, findUserIdsWithModule } from '@/lib/notifications/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const clip = (v: unknown, n: number) => String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, n);

/** POST { name, email, organization?, phone?, message, lang, website(honeypot) } – zájem o spolupráci (max. 3/hod/IP). */
export async function POST(req: Request) {
  const blocked = await moduleApiGuard(req, 'partners_portal');
  if (blocked) return blocked;
  const g = await guardPublicJsonPost(req, { keyPrefix: 'partner_inquiry', windowMs: 60 * 60_000, max: 3, honeypotResponse: { ok: true } });
  if (!g.ok) return g.response;
  const b = g.body;
  const name = clip(b.name, 120);
  const email = clip(b.email, 160).toLowerCase();
  const organization = clip(b.organization, 160) || null;
  const phone = clip(b.phone, 40) || null;
  const message = clip(b.message, 3000);
  const lang = b.lang === 'en' ? 'en' : 'cs';
  if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || message.length < 10) {
    return NextResponse.json({ ok: false, error: 'BAD_INPUT' }, { status: 400 });
  }
  const salt = String(process.env.TICKET_SIGNING_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || 'pupen');
  const ipHash = crypto.createHmac('sha256', salt).update(`partner:${g.ip}`).digest('hex').slice(0, 32);
  const supabase = getServerSupabase();
  const ins = await supabase.from('partner_inquiries').insert([{ name, email, organization, phone, message, lang, ip_hash: ipHash }]).select('id').single();
  if (ins.error) return NextResponse.json({ ok: false, error: 'SAVE_FAILED' }, { status: 500 });
  try {
    const ids = await findUserIdsWithModule('partners', 'edit');
    await createNotifications(
      ids.map((userId) => ({
        userId,
        type: 'system' as const,
        title: `Nová poptávka spolupráce: ${organization || name}`,
        body: message.slice(0, 200),
        linkUrl: '/cs/admin/dashboard?tab=partners',
        dedupeKey: `partner_inquiry:${ins.data.id}:${userId}`,
      })),
    );
  } catch {}
  return NextResponse.json({ ok: true });
}
