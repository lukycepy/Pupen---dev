import { ImageResponse } from 'next/og';
import { supabase } from '@/lib/supabase';
import { BrandOgCard, OG_SIZE, formatOgDate, getLogoDataUri } from '@/lib/og/brand';

export const runtime = 'nodejs';
export const revalidate = 600;
export const size = OG_SIZE;
export const contentType = 'image/png';
export const alt = 'Novinky spolku Pupen';

type PostRow = { title: string | null; title_en: string | null; category: string | null; published_at: string | null };

async function loadPost(id: string): Promise<PostRow | null> {
  try {
    const r = await supabase
      .from('posts')
      .select('title, title_en, category, published_at')
      .eq('id', id)
      .not('published_at', 'is', null)
      .lte('published_at', new Date().toISOString())
      .maybeSingle();
    return (r.data as PostRow | null) || null;
  } catch {
    return null;
  }
}

/** Náhled pro sdílení novinky. */
export default async function Image({ params }: { params: Promise<{ lang: string; id: string }> }) {
  const { lang, id } = await params;
  const en = lang === 'en';
  const [post, logo] = await Promise.all([/^[0-9a-f-]{36}$/i.test(id) ? loadPost(id) : Promise.resolve(null), getLogoDataUri()]);
  const title = (en && post?.title_en ? post.title_en : post?.title) || (en ? 'News from Pupen' : 'Novinky spolku Pupen');
  const meta = [formatOgDate(post?.published_at, lang), post?.category].filter(Boolean).join(' · ');
  return new ImageResponse(<BrandOgCard logo={logo} eyebrow={en ? 'News' : 'Novinka'} title={title} meta={meta} footer={`pupen.org/${lang}/novinky`} />, size);
}
