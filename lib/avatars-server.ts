import { getServerSupabase } from '@/lib/supabase-server';

export const AVATAR_BUCKET = 'member-avatars';
export const avatarPath = (userId: string) => `${userId}.webp`;

/** Krátkodobé podepsané odkazy na fotky (bucket je privátní). Volat jen po ověření člena. Chyba = bez fotek. */
export async function signAvatars(paths: (string | null | undefined)[]): Promise<Map<string, string>> {
  const list = [...new Set(paths.filter((p): p is string => !!p))];
  const out = new Map<string, string>();
  if (!list.length) return out;
  try {
    const { data, error } = await getServerSupabase().storage.from(AVATAR_BUCKET).createSignedUrls(list, 3600);
    if (error) throw error;
    for (const item of data ?? []) if (item.path && item.signedUrl) out.set(item.path, item.signedUrl);
  } catch (error) {
    console.error('[avatars]', error instanceof Error ? error.message : error);
  }
  return out;
}

export async function loadBioAndAvatar(userId: string): Promise<{ bio: string; avatarUrl: string | null }> {
  try {
    const { data, error } = await getServerSupabase().from('profiles').select('bio, avatar_path').eq('id', userId).maybeSingle();
    if (error) throw error;
    const path = (data?.avatar_path as string | null) ?? null;
    return { bio: (data?.bio as string | null) ?? '', avatarUrl: path ? ((await signAvatars([path])).get(path) ?? null) : null };
  } catch (error) {
    console.error('[avatars]', error instanceof Error ? error.message : error);
    return { bio: '', avatarUrl: null };
  }
}
