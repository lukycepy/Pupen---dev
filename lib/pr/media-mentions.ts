import { getServerSupabase } from '@/lib/supabase-server';

export type MediaMention = { id: string; title: string; outlet: string; published_on: string; url: string | null; excerpt: string | null; kind: 'press' | 'tv' | 'radio' | 'online' | 'czu' };

/** Veřejně viditelné zmínky v médiích (nejnovější první). Při chybě DB vrací prázdný seznam. */
export async function getPublicMediaMentions(limit = 200): Promise<MediaMention[]> {
  try {
    const res = await getServerSupabase()
      .from('media_mentions')
      .select('id, title, outlet, published_on, url, excerpt, kind')
      .eq('is_visible', true)
      .order('published_on', { ascending: false })
      .limit(limit);
    return (res.data || []) as MediaMention[];
  } catch {
    return [];
  }
}
