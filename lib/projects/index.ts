export const PROJECT_STATUSES = ['open', 'in_progress', 'paused', 'done', 'closed', 'archived'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

/** Stavy, ve kterých se lze do projektu hlásit. */
export const PROJECT_JOINABLE: readonly ProjectStatus[] = ['open', 'in_progress'];

export const PROJECT_MEMBER_ROLES = ['lead', 'organizer', 'volunteer', 'member'] as const;
export type ProjectMemberRole = (typeof PROJECT_MEMBER_ROLES)[number];

export const PROJECT_MEMBER_STATUSES = ['pending', 'approved', 'rejected', 'left'] as const;
export type ProjectMemberStatus = (typeof PROJECT_MEMBER_STATUSES)[number];

export type ProjectRow = {
  id: string;
  created_at: string;
  updated_at: string;
  title: string;
  description: string;
  tags: string[];
  status: ProjectStatus;
  owner_id: string | null;
  created_by_email: string | null;
  event_id: string | null;
};

export type ProjectMemberRow = {
  id: string;
  created_at: string;
  project_id: string;
  user_id: string;
  role: ProjectMemberRole;
  status: ProjectMemberStatus;
  message: string | null;
  decided_at: string | null;
  decided_by_email: string | null;
};

export function parseTags(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : [];
  return Array.from(new Set(list.map((t) => String(t).trim().slice(0, 40)).filter(Boolean))).slice(0, 12);
}

/** Validace vstupu projektu (create = vše povinné, update = jen předaná pole). */
export function parseProjectInput(body: Record<string, unknown>, mode: 'create' | 'update') {
  const row: Partial<Pick<ProjectRow, 'title' | 'description' | 'tags' | 'status' | 'event_id' | 'owner_id'>> = {};
  if (mode === 'create' || 'title' in body) {
    const title = String(body.title ?? '').trim();
    if (!title || title.length > 200) return { ok: false as const, error: 'INVALID_TITLE' };
    row.title = title;
  }
  if (mode === 'create' || 'description' in body) {
    const description = String(body.description ?? '').trim();
    if (description.length > 5000) return { ok: false as const, error: 'INVALID_DESCRIPTION' };
    if (mode === 'create' && !description) return { ok: false as const, error: 'INVALID_DESCRIPTION' };
    row.description = description;
  }
  if ('tags' in body) row.tags = parseTags(body.tags);
  if ('status' in body) {
    const status = String(body.status);
    if (!(PROJECT_STATUSES as readonly string[]).includes(status)) return { ok: false as const, error: 'INVALID_STATUS' };
    row.status = status as ProjectStatus;
  }
  if ('event_id' in body) {
    const ev = body.event_id ? String(body.event_id) : null;
    if (ev && !/^[0-9a-f-]{36}$/i.test(ev)) return { ok: false as const, error: 'INVALID_EVENT' };
    row.event_id = ev;
  }
  if ('owner_id' in body) {
    const ow = body.owner_id ? String(body.owner_id) : null;
    if (ow && !/^[0-9a-f-]{36}$/i.test(ow)) return { ok: false as const, error: 'INVALID_OWNER' };
    row.owner_id = ow;
  }
  return { ok: true as const, row };
}
