import { ImageResponse } from 'next/og';
import { supabase } from '@/lib/supabase';
import { BrandOgCard, OG_SIZE, getLogoDataUri } from '@/lib/og/brand';

export const runtime = 'nodejs';
export const revalidate = 3600;
export const size = OG_SIZE;
export const contentType = 'image/png';
export const alt = 'Harmonogram akademického roku';

type Row = { title: string; title_en: string | null; start_date: string; academic_year: string | null };

async function nextItem(): Promise<Row | null> {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const r = await supabase
      .from('academic_schedule')
      .select('title, title_en, start_date, academic_year')
      .eq('is_active', true)
      .gte('start_date', today)
      .in('scope', ['CZU', 'FAPPZ'])
      .order('start_date', { ascending: true })
      .limit(1);
    return ((r.data || [])[0] as Row | undefined) || null;
  } catch {
    return null;
  }
}

/** Náhled pro sdílení /harmonogram: nejbližší termín roku. */
export default async function Image({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  const en = lang === 'en';
  const [it, logo] = await Promise.all([nextItem(), getLogoDataUri()]);
  const d = it ? new Date(`${it.start_date}T12:00:00Z`).toLocaleDateString(en ? 'en-GB' : 'cs-CZ', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  const meta = it ? `${en ? 'Next' : 'Nejbližší'}: ${(en && it.title_en) || it.title} · ${d}` : en ? 'Exams, holidays, open days and more' : 'Zkouškové, prázdniny, DOD, státnice a další';
  const year = it?.academic_year ? ` ${it.academic_year}` : '';
  return new ImageResponse(
    <BrandOgCard logo={logo} eyebrow={en ? 'Academic year' : 'Akademický rok'} title={(en ? 'Academic year schedule' : 'Harmonogram akademického roku') + year} meta={meta} footer={`pupen.org/${lang}/harmonogram`} />,
    size,
  );
}
