import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabase-server';
import { guardPublicJsonPost } from '@/lib/public-post-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const res = await getServerSupabase()
      .from('tutoring_offers')
      .select('id, created_at, kind, subject, faculty, price_czk, price_note, author_name, contact, description')
      .eq('status', 'approved')
      .order('created_at', { ascending: false })
      .limit(300);
    if (res.error) throw res.error;
    return NextResponse.json({ ok: true, rows: res.data || [] });
  } catch {
    return NextResponse.json({ ok: false, rows: [] });
  }
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export async function POST(req: Request) {
  try {
    const g = await guardPublicJsonPost(req, { keyPrefix: 'tutoring_submit', windowMs: 60 * 60_000, max: 5 });
    if (!g.ok) return g.response;
    const b = g.body;
    if (str(b.hp, 50)) return NextResponse.json({ ok: true }); // honeypot
    const subject = str(b.subject, 120);
    const authorName = str(b.author_name, 80);
    const contact = str(b.contact, 160);
    if (!subject || !authorName || contact.length < 3) {
      return NextResponse.json({ error: 'Vyplňte předmět, jméno a kontakt.' }, { status: 400 });
    }
    const priceRaw = b.price_czk === '' || b.price_czk == null ? null : Number(b.price_czk);
    const price = priceRaw != null && Number.isFinite(priceRaw) && priceRaw >= 0 && priceRaw <= 100000 ? Math.round(priceRaw) : null;
    const ins = await getServerSupabase().from('tutoring_offers').insert([
      {
        kind: b.kind === 'request' ? 'request' : 'offer',
        subject,
        faculty: str(b.faculty, 60) || null,
        price_czk: price,
        price_note: str(b.price_note, 80) || null,
        author_name: authorName,
        contact,
        description: str(b.description, 1000) || null,
        status: 'pending',
      },
    ]);
    if (ins.error) throw ins.error;
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'Nepodařilo se uložit, zkuste to později.' }, { status: 500 });
  }
}
