import { ImageResponse } from 'next/og';
import { supabase } from '@/lib/supabase';
import { BrandOgCard, OG_SIZE, formatOgDate, getLogoDataUri } from '@/lib/og/brand';

export const runtime = 'nodejs';
export const revalidate = 600;
export const size = OG_SIZE;
export const contentType = 'image/png';
export const alt = 'Akce spolku Pupen';

type EventRow = { title: string | null; title_en: string | null; date: string | null; time: string | null; location: string | null; location_en: string | null; category: string | null };

async function loadEvent(id: string): Promise<EventRow | null> {
  try {
    const nowIso = new Date().toISOString();
    const r = await supabase
      .from('events')
      .select('title, title_en, date, time, location, location_en, category')
      .eq('id', id)
      .lte('published_at', nowIso)
      .eq('is_member_only', false)
      .maybeSingle();
    return (r.data as EventRow | null) || null;
  } catch {
    return null;
  }
}

/** Náhled pro sdílení detailu akce (Instagram, Facebook, Messenger, WhatsApp). */
export default async function Image({ params }: { params: Promise<{ lang: string; id: string }> }) {
  const { lang, id } = await params;
  const en = lang === 'en';
  const [ev, logo] = await Promise.all([/^[0-9a-f-]{36}$/i.test(id) ? loadEvent(id) : Promise.resolve(null), getLogoDataUri()]);
  const title = (en && ev?.title_en ? ev.title_en : ev?.title) || (en ? 'Pupen events' : 'Akce spolku Pupen');
  const date = formatOgDate(ev?.date, lang);
  const place = (en && ev?.location_en ? ev.location_en : ev?.location) || '';
  const meta = [date, ev?.time, place].filter(Boolean).join(' · ');
  return new ImageResponse(<BrandOgCard logo={logo} eyebrow={en ? 'Event' : 'Akce'} title={title} meta={meta} footer={`pupen.org/${lang}/akce`} />, size);
}
