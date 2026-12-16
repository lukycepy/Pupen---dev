import { createHash, randomInt } from 'node:crypto';
import { requireUser, type AuthContext } from '@/lib/auth';
import { SUPPORTABLE, type BoardItem, type Kind } from '@/lib/board';
import type { SiteModule } from '@/lib/content';
import { getModuleAccess } from '@/lib/public-content';
import { getServerSupabase } from '@/lib/supabase-server';
import { todayPrague } from '@/lib/calendar';

export const BOARD_KEY = 'board.config';

/** Modul je pro aktuálního návštěvníka viditelný. */
export async function boardOn(): Promise<boolean> {
  try {
    return (await getModuleAccess('board' as SiteModule)) === 'ok';
  } catch {
    return false;
  }
}

export async function commentsEnabled(): Promise<boolean> {
  const { data } = await getServerSupabase().from('site_settings').select('value').eq('key', BOARD_KEY).maybeSingle();
  return (data?.value as { comments?: boolean } | null)?.comments === true;
}

export const optionalUser = (req: Request): Promise<AuthContext | null> => requireUser(req).catch(() => null);
export const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');

const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
export const roomCode = () => Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

/** Zveřejněné a neprošlé položky; kontakt jen přihlášeným, vlastní čekající vidí autor. */
export async function listItems(kind: Kind, userId: string | null): Promise<BoardItem[]> {
  const db = getServerSupabase();
  let query = db.from('board_items').select('*').eq('kind', kind).or(`expires_at.is.null,expires_at.gte.${todayPrague()}`).order('created_at', { ascending: false }).limit(200);
  query = userId ? query.or(`status.eq.published,author_id.eq.${userId}`) : query.eq('status', 'published');
  const { data, error } = await query;
  if (error) throw error;
  const rows = data ?? [];
  const support = SUPPORTABLE.includes(kind) && rows.length ? ((await db.from('board_support').select('item_id, user_id').in('item_id', rows.map((r) => r.id))).data ?? []) : [];
  const items = rows.map((r) => {
    const votes = support.filter((s) => s.item_id === r.id);
    return { id: r.id, kind: r.kind, title: r.title, body: r.body, contact: userId ? r.contact : '', url: r.url, rating: r.rating, created_at: r.created_at, status: r.status, support: votes.length, supported: votes.some((s) => s.user_id === userId), mine: !!userId && r.author_id === userId } as BoardItem;
  });
  return kind === 'idea' ? items.sort((a, b) => b.support - a.support) : items;
}
