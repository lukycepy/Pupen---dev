import { getServerSupabase } from '@/lib/supabase-server';
import type { RbacModuleId } from '@/lib/rbac/registry';

export const NOTIFICATION_TYPES = [
  'event_reminder',
  'loan_overdue',
  'loan_status',
  'checklist_due',
  'badge_earned',
  'moderation',
  'system',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export type NotificationInput = {
  userId: string;
  type: NotificationType;
  title: string;
  body?: string | null;
  linkUrl?: string | null;
  /** Unikátní klíč; stejná notifikace se se stejným klíčem nikdy nevytvoří podruhé. */
  dedupeKey?: string | null;
};

const clip = (v: unknown, n: number) => {
  const s = String(v ?? '').trim();
  return s ? s.slice(0, n) : null;
};

/**
 * Vytvoří notifikace (service role). Duplicity podle dedupe_key se tiše přeskočí.
 * Chyby (např. chybějící tabulka před migrací) nikdy nepropadnou do volající akce.
 */
export async function createNotifications(items: NotificationInput[]): Promise<number> {
  const rows = items
    .filter((n) => n.userId && n.title)
    .map((n) => ({
      user_id: n.userId,
      type: n.type,
      title: clip(n.title, 200) as string,
      body: clip(n.body, 1000),
      link_url: clip(n.linkUrl, 500),
      dedupe_key: clip(n.dedupeKey, 300),
    }));
  if (!rows.length) return 0;
  try {
    const sb = getServerSupabase();
    let created = 0;
    for (let i = 0; i < rows.length; i += 200) {
      const chunk = rows.slice(i, i + 200);
      const withKey = chunk.filter((r) => r.dedupe_key);
      const withoutKey = chunk.filter((r) => !r.dedupe_key);
      if (withKey.length) {
        const r = await sb.from('user_notifications').upsert(withKey, { onConflict: 'dedupe_key', ignoreDuplicates: true }).select('id');
        if (!r.error) created += r.data?.length || 0;
      }
      if (withoutKey.length) {
        const r = await sb.from('user_notifications').insert(withoutKey).select('id');
        if (!r.error) created += r.data?.length || 0;
      }
    }
    return created;
  } catch {
    return 0;
  }
}

export async function createNotification(item: NotificationInput) {
  return createNotifications([item]);
}

/** Uživatelé s oprávněním k modulu: superadmini, příznaky v profilu a dynamické role. */
export async function findUserIdsWithModule(moduleId: RbacModuleId, level: 'view' | 'edit' = 'view'): Promise<string[]> {
  const sb = getServerSupabase();
  const keys = level === 'edit' ? [`can_edit_${moduleId}`] : [`can_view_${moduleId}`, `can_edit_${moduleId}`];
  const ids = new Set<string>();
  try {
    const orFilter = ['can_manage_admins.eq.true', ...keys.map((k) => `${k}.eq.true`)].join(',');
    const p = await sb.from('profiles').select('id').or(orFilter).limit(500);
    for (const r of (p.data || []) as Array<{ id: string }>) ids.add(r.id);
  } catch {}
  try {
    const roles = await sb.from('app_roles').select('id, permissions').limit(500);
    const roleIds = ((roles.data || []) as Array<{ id: string; permissions: Record<string, unknown> | null }>)
      .filter((r) => keys.some((k) => r.permissions?.[k] === true))
      .map((r) => r.id);
    if (roleIds.length) {
      const ur = await sb.from('app_user_roles').select('user_id').in('role_id', roleIds).limit(1000);
      for (const r of (ur.data || []) as Array<{ user_id: string }>) ids.add(r.user_id);
    }
  } catch {}
  return [...ids];
}

/** Převede volný text řešitele (e-mail nebo „Jméno Příjmení“) na id uživatele. */
export async function resolveUserIdByAssignee(assignee: string | null | undefined): Promise<string | null> {
  const text = String(assignee || '').trim();
  if (!text) return null;
  const sb = getServerSupabase();
  try {
    if (text.includes('@')) {
      const email = text.toLowerCase().replace(/[,()%*\s"]/g, '');
      const r = await sb.from('profiles').select('id').or(`email.ilike.${email},czu_email.ilike.${email}`).limit(1);
      return (r.data?.[0] as { id?: string } | undefined)?.id || null;
    }
    const parts = text.split(/\s+/).filter(Boolean);
    if (parts.length < 2) return null;
    const first = parts[0].replace(/[,%()]/g, '');
    const last = parts.slice(1).join(' ').replace(/[,%()]/g, '');
    const r = await sb.from('profiles').select('id').ilike('first_name', first).ilike('last_name', last).limit(2);
    // Jednoznačná shoda, jinak raději nikoho.
    return r.data && r.data.length === 1 ? (r.data[0] as { id: string }).id : null;
  } catch {
    return null;
  }
}

/** Mapuje e-maily na id uživatelů (profily). */
export async function userIdsByEmails(emails: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const list = [...new Set(emails.map((e) => String(e || '').trim().toLowerCase()).filter((e) => e.includes('@')))];
  if (!list.length) return out;
  const sb = getServerSupabase();
  for (let i = 0; i < list.length; i += 200) {
    try {
      const r = await sb.from('profiles').select('id, email').in('email', list.slice(i, i + 200));
      for (const p of (r.data || []) as Array<{ id: string; email: string | null }>) {
        if (p.email) out.set(p.email.toLowerCase(), p.id);
      }
    } catch {}
  }
  return out;
}

/** Datum (YYYY-MM-DD) v pražském čase, posunuté o `offsetDays`. */
export function pragueDay(offsetDays = 0, from = new Date()) {
  const d = new Date(from.getTime() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** Začátek pražského dne `day` (YYYY-MM-DD) jako ISO v UTC. */
export function pragueDayStartIso(day: string) {
  const guess = new Date(`${day}T00:00:00Z`);
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Prague', hour: '2-digit', hourCycle: 'h23' }).format(guess);
  const offsetHours = Number(parts) || 0; // 1 (zima) nebo 2 (léto)
  return new Date(guess.getTime() - offsetHours * 3_600_000).toISOString();
}
