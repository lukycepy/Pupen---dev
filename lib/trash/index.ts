import { getServerSupabase } from '@/lib/supabase-server';
import { logSystemAudit, type AuditActorType } from '@/lib/audit/audit-log';

/** Koš: soft delete akcí, článků a členů s automatickým trvalým smazáním po 30 dnech. */
export const TRASH_RETENTION_DAYS = 30;
export const TRASH_ENTITIES = ['events', 'posts', 'profiles'] as const;
export type TrashEntity = (typeof TRASH_ENTITIES)[number];

export function isTrashEntity(v: unknown): v is TrashEntity {
  return typeof v === 'string' && (TRASH_ENTITIES as readonly string[]).includes(v);
}

export type TrashItem = { entity: TrashEntity; id: string; label: string; deleted_at: string; deleted_by: string | null; purge_at: string };

const SELECT: Record<TrashEntity, string> = {
  events: 'id, title, date, deleted_at, deleted_by',
  posts: 'id, title, deleted_at, deleted_by',
  profiles: 'id, first_name, last_name, email, deleted_at, deleted_by',
};

function labelOf(entity: TrashEntity, r: Record<string, unknown>) {
  if (entity === 'profiles') return [r.first_name, r.last_name].filter(Boolean).join(' ') || String(r.email || r.id);
  if (entity === 'events') return `${r.title || r.id}${r.date ? ` (${String(r.date).slice(0, 10)})` : ''}`;
  return String(r.title || r.id);
}

const purgeAt = (deletedAt: string) => new Date(Date.parse(deletedAt) + TRASH_RETENTION_DAYS * 86_400_000).toISOString();

export async function listTrash(): Promise<TrashItem[]> {
  const sb = getServerSupabase();
  const out: TrashItem[] = [];
  for (const entity of TRASH_ENTITIES) {
    const res = await sb.from(entity).select(SELECT[entity]).not('deleted_at', 'is', null).order('deleted_at', { ascending: false }).limit(500);
    if (res.error) throw res.error;
    for (const r of (res.data || []) as unknown as Record<string, unknown>[]) {
      const deleted_at = String(r.deleted_at);
      out.push({ entity, id: String(r.id), label: labelOf(entity, r), deleted_at, deleted_by: (r.deleted_by as string) || null, purge_at: purgeAt(deleted_at) });
    }
  }
  return out.sort((a, b) => b.deleted_at.localeCompare(a.deleted_at));
}

/** Přesun do koše. U členů se zároveň zablokuje přihlášení (obnovení ho vrátí). */
export async function moveToTrash(entity: TrashEntity, ids: string[], by: string | null) {
  const sb = getServerSupabase();
  const now = new Date().toISOString();
  const res = await sb.from(entity).update({ deleted_at: now, deleted_by: by }).in('id', ids).is('deleted_at', null).select('id');
  if (res.error) throw res.error;
  const moved = ((res.data || []) as Array<{ id: string }>).map((r) => r.id);
  if (entity === 'profiles') {
    for (const id of moved) await sb.auth.admin.updateUserById(id, { ban_duration: '876000h' }).catch(() => null);
  }
  await logSystemAudit({ actorType: 'admin', actorEmail: by, action: 'TRASH_MOVE', entityType: entity, entityId: moved.join(',').slice(0, 200), details: { count: moved.length } });
  return moved.length;
}

export async function restoreFromTrash(entity: TrashEntity, ids: string[], by: string | null) {
  const sb = getServerSupabase();
  const res = await sb.from(entity).update({ deleted_at: null, deleted_by: null }).in('id', ids).not('deleted_at', 'is', null).select('id');
  if (res.error) throw res.error;
  const restored = ((res.data || []) as Array<{ id: string }>).map((r) => r.id);
  if (entity === 'profiles') {
    for (const id of restored) await sb.auth.admin.updateUserById(id, { ban_duration: 'none' }).catch(() => null);
  }
  await logSystemAudit({ actorType: 'admin', actorEmail: by, action: 'TRASH_RESTORE', entityType: entity, entityId: restored.join(',').slice(0, 200), details: { count: restored.length } });
  return restored.length;
}

/** Trvalé smazání (jen položky, které už jsou v koši). */
export async function purgeFromTrash(entity: TrashEntity, ids: string[], actor: { type: AuditActorType; email: string | null }) {
  const sb = getServerSupabase();
  const cur = await sb.from(entity).select('id').in('id', ids).not('deleted_at', 'is', null);
  if (cur.error) throw cur.error;
  const targets = ((cur.data || []) as Array<{ id: string }>).map((r) => r.id);
  let purged = 0;
  const failed: string[] = [];
  for (const id of targets) {
    if (entity === 'profiles') {
      const del = await sb.auth.admin.deleteUser(id);
      if (del.error && !/not.?found/i.test(del.error.message)) {
        failed.push(id);
        continue;
      }
    }
    const res = await sb.from(entity).delete().eq('id', id);
    if (res.error) failed.push(id);
    else purged++;
  }
  await logSystemAudit({ actorType: actor.type, actorEmail: actor.email, action: 'TRASH_PURGE', entityType: entity, details: { purged, failed: failed.length } });
  return { purged, failed };
}

/** Cron: trvale smaže položky v koši starší než 30 dní. */
export async function purgeExpiredTrash() {
  const sb = getServerSupabase();
  const cutoff = new Date(Date.now() - TRASH_RETENTION_DAYS * 86_400_000).toISOString();
  const result: Record<string, { purged: number; failed: number }> = {};
  for (const entity of TRASH_ENTITIES) {
    const res = await sb.from(entity).select('id').lt('deleted_at', cutoff).limit(500);
    if (res.error) throw res.error;
    const ids = ((res.data || []) as Array<{ id: string }>).map((r) => r.id);
    if (!ids.length) {
      result[entity] = { purged: 0, failed: 0 };
      continue;
    }
    const r = await purgeFromTrash(entity, ids, { type: 'cron', email: null });
    result[entity] = { purged: r.purged, failed: r.failed.length };
  }
  return result;
}
