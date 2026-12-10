import { NextResponse } from 'next/server';
import { guardPublicJsonPost } from '@/lib/public-post-guard';
import { rateLimit } from '@/lib/rate-limit';
import {
  findShortLinkBySlug,
  isShortLinkExpired,
  normalizeSlug,
  registerShortLinkClick,
  verifyLinkPassword,
} from '@/lib/links/shortlinks';

export const dynamic = 'force-dynamic';

/** POST /api/links/unlock { slug, password } → { url } pro odkaz chráněný heslem. */
export async function POST(req: Request) {
  const g = await guardPublicJsonPost(req, {
    keyPrefix: 'short_link_unlock',
    windowMs: 10 * 60 * 1000,
    max: 30,
    honeypot: false,
    tooManyMessage: 'Příliš mnoho pokusů. Zkuste to prosím později. / Too many attempts.',
  });
  if (!g.ok) return g.response;

  const slug = normalizeSlug(g.body.slug);
  const password = typeof g.body.password === 'string' ? g.body.password : '';
  if (!slug || !password) return NextResponse.json({ error: 'Zadejte heslo. / Enter the password.' }, { status: 400 });

  // Druhá vrstva proti hádání hesla: limit na kombinaci IP + slug.
  const rl = await rateLimit({ bucket: 'short_link_unlock_slug', key: `${g.ip}:${slug.toLowerCase()}`, windowMs: 10 * 60 * 1000, max: 10 });
  if (!rl.ok) {
    return NextResponse.json(
      { error: 'Příliš mnoho pokusů. Zkuste to prosím později. / Too many attempts.' },
      { status: 429, headers: { 'Retry-After': String(Math.ceil(rl.retryAfterMs / 1000)) } },
    );
  }

  const link = await findShortLinkBySlug(slug);
  if (!link || !link.is_active) return NextResponse.json({ error: 'Odkaz neexistuje. / Link not found.' }, { status: 404 });
  if (isShortLinkExpired(link)) return NextResponse.json({ error: 'Platnost odkazu vypršela. / Link expired.' }, { status: 410 });
  if (!verifyLinkPassword(password, link.password_hash)) {
    return NextResponse.json({ error: 'Nesprávné heslo. / Wrong password.' }, { status: 403 });
  }

  await registerShortLinkClick(link.id, req.headers.get('user-agent'));
  return NextResponse.json({ ok: true, url: link.target_url }, { headers: { 'Cache-Control': 'no-store' } });
}
