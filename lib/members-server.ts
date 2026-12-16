import { hasModulePermission, isRole, type ModuleVisibility, type Profile } from '@/lib/rbac';
import type { AuthContext } from '@/lib/auth';
import { BYLAWS_VERSION, MEMBER_DOCUMENT_COLUMNS, MEMBER_PROFILE_COLUMNS, toMemberProfile, type MemberDocument, type MemberModule, type MemberProfile } from '@/lib/members';
import { getServerSupabase } from '@/lib/supabase-server';

/**
 * Modul 4: serverové pomocníky Členského portálu. Používají service role, proto je volej až po
 * requireUser() / getSessionUser() / requireModulePermission() (pravidlo 7).
 */

export class ModuleHidden extends Error {
  constructor() {
    super('module_hidden');
    this.name = 'ModuleHidden';
  }
}

/** Viditelnost modulu z module_settings. Chybějící řádek nebo chyba DB = 'hidden' (CUST-001). */
export async function getModuleVisibility(moduleKey: MemberModule): Promise<ModuleVisibility> {
  try {
    const { data, error } = await getServerSupabase().from('module_settings').select('visibility').eq('module_key', moduleKey).maybeSingle();
    if (error) throw error;
    const v = data?.visibility;
    return v === 'public' || v === 'members' || v === 'admin_only' ? v : 'hidden';
  } catch (error) {
    console.error(`[members] module_settings(${moduleKey}):`, error instanceof Error ? error.message : error);
    return 'hidden';
  }
}

/**
 * Smí přihlášený uživatel modul vidět? Stejná pravidla jako SQL module_readable():
 * public / members → každý aktivní přihlášený účet, admin_only → oprávnění 'view' k modulu, hidden → nikdo.
 */
export function moduleVisibleFor(profile: Pick<Profile, 'role' | 'is_active' | 'module_permissions'>, moduleKey: MemberModule, visibility: ModuleVisibility): boolean {
  if (!profile.is_active || !isRole(profile.role)) return false;
  if (visibility === 'public' || visibility === 'members') return true;
  if (visibility === 'admin_only') return hasModulePermission(profile, moduleKey, 'view');
  return false;
}

/** Pojistka uživatelského API modulu: skrytý modul → ModuleHidden (route vrátí 404). */
export async function assertMemberModule(ctx: AuthContext, moduleKey: MemberModule): Promise<void> {
  if (!moduleVisibleFor(ctx.profile, moduleKey, await getModuleVisibility(moduleKey))) throw new ModuleHidden();
}

export async function loadMemberProfile(userId: string): Promise<MemberProfile> {
  const { data, error } = await getServerSupabase().from('profiles').select(MEMBER_PROFILE_COLUMNS).eq('id', userId).maybeSingle();
  if (error) throw error;
  return toMemberProfile(data as Record<string, unknown> | null);
}

export async function loadMemberCardToken(userId: string): Promise<string | null> {
  const { data, error } = await getServerSupabase().from('profiles').select('member_card_token, is_member, is_active').eq('id', userId).maybeSingle();
  if (error) throw error;
  return data?.is_member && data.is_active && typeof data.member_card_token === 'string' ? data.member_card_token : null;
}

/** Smí uživatel číst interní dokumenty? Aktivní člen, nebo správce modulu members. */
export function canReadMemberDocuments(profile: Profile, member: Pick<MemberProfile, 'is_member'>): boolean {
  return (profile.is_active && member.is_member) || hasModulePermission(profile, 'members', 'view');
}

export async function listMemberDocuments(): Promise<MemberDocument[]> {
  const { data, error } = await getServerSupabase()
    .from('member_documents')
    .select(MEMBER_DOCUMENT_COLUMNS)
    .order('meeting_date', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: false })
    .limit(500);
  if (error) throw error;
  return (data ?? []) as MemberDocument[];
}

/** Moje registrace na akce (MEM-020): jen řádky s user_id přihlášeného uživatele, bez anonymizovaných. */
export type MyRegistration = {
  id: string;
  status: string;
  payment_status: string;
  ticket_token: string;
  created_at: string;
  /** EVT-057: byl na akci odbaven na check-inu. */
  attended: boolean;
  event: { slug: string; title_cs: string; title_en: string; starts_at: string } | null;
};

export async function listMyRegistrations(userId: string): Promise<MyRegistration[]> {
  const supabase = getServerSupabase();
  const { data, error } = await supabase
    .from('event_registrations')
    .select('id, event_id, status, payment_status, ticket_token, created_at, checked_in_at')
    .eq('user_id', userId)
    .is('anonymized_at', null)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw error;
  const rows = data ?? [];
  const eventIds = [...new Set(rows.map((r) => r.event_id as string))];
  const events = new Map<string, MyRegistration['event']>();
  if (eventIds.length) {
    const { data: ev, error: evError } = await supabase.from('events').select('id, slug, title_cs, title_en, starts_at').in('id', eventIds).is('deleted_at', null);
    if (evError) throw evError;
    for (const e of ev ?? []) events.set(e.id as string, { slug: e.slug, title_cs: e.title_cs, title_en: e.title_en, starts_at: e.starts_at });
  }
  return rows
    .map((r) => ({
      id: r.id as string,
      status: r.status as string,
      payment_status: r.payment_status as string,
      ticket_token: r.ticket_token as string,
      created_at: r.created_at as string,
      attended: !!r.checked_in_at,
      event: events.get(r.event_id as string) ?? null,
    }))
    .filter((r) => r.event !== null);
}

/** Počet členů s hlasovacím právem (aktivní účet + is_member), pro kvórum a projekci. */
export async function countEligibleVoters(): Promise<number> {
  const { count, error } = await getServerSupabase().from('profiles').select('id', { count: 'exact', head: true }).eq('is_member', true).eq('is_active', true);
  if (error) throw error;
  return count ?? 0;
}

/** MEM-038 / MEM-054: moje historie funkcí a souhlas se stanovami aktuální verze. Chyba = prázdné hodnoty (render nesmí padat). */
export async function loadMemberExtras(userId: string): Promise<{ history: { id: string; position: string; start_date: string; end_date: string | null }[]; bylawsAccepted: boolean; endRequestedAt: string | null }> {
  const supabase = getServerSupabase();
  try {
    const [history, consent, endReq] = await Promise.all([
      supabase.from('member_position_history').select('id, position, start_date, end_date').eq('profile_id', userId).order('start_date', { ascending: false }).limit(50),
      supabase.from('user_consents').select('id').eq('user_id', userId).eq('document_type', 'bylaws').eq('document_version', BYLAWS_VERSION).is('revoked_at', null).maybeSingle(),
      supabase.from('profiles').select('membership_end_requested_at').eq('id', userId).maybeSingle(),
    ]);
    if (history.error) throw history.error;
    if (consent.error) throw consent.error;
    return { history: history.data ?? [], bylawsAccepted: !!consent.data, endRequestedAt: endReq.error ? null : ((endReq.data?.membership_end_requested_at as string | null) ?? null) };
  } catch (error) {
    console.error('[members] extras:', error instanceof Error ? error.message : error);
    return { history: [], bylawsAccepted: false, endRequestedAt: null };
  }
}
