import { getServerSupabase } from '@/lib/supabase-server';

export type PublicDocument = {
  id: string;
  title: string;
  titleEn: string | null;
  category: string | null;
  publishedAt: string | null;
};

/** Veřejně publikované dokumenty spolku (stanovy, zápisy, výroční zprávy). Jen `access_level = public`. */
export async function listPublicDocuments(limit = 100): Promise<PublicDocument[]> {
  const res = await getServerSupabase()
    .from('documents')
    .select('id, title, title_en, category, published_at, created_at, access_level, is_member_only')
    .eq('access_level', 'public')
    .order('published_at', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: false })
    .limit(limit);
  if (res.error) return [];
  return (res.data || [])
    .filter((d: any) => d.is_member_only !== true && (!d.published_at || new Date(d.published_at).getTime() <= Date.now()))
    .map((d: any) => ({
      id: String(d.id),
      title: String(d.title || ''),
      titleEn: d.title_en ? String(d.title_en) : null,
      category: d.category ? String(d.category) : null,
      publishedAt: d.published_at ? String(d.published_at) : d.created_at ? String(d.created_at) : null,
    }));
}
