import { getServerSupabase } from '@/lib/supabase-server';
import { hasModulePermission } from '@/lib/server-auth';
import type { RbacModuleId } from '@/lib/rbac/registry';

/**
 * Jednotná schvalovací fronta (Pupen Control → Ke schválení).
 * Agreguje čekající položky z jednotlivých modulů; každý zdroj se načte jen tehdy,
 * když má admin oprávnění číst příslušný RBAC modul.
 */

export type ApprovalSourceId = 'applications' | 'refunds' | 'blog' | 'comments' | 'reports';

export type ApprovalItem = {
  id: string;
  title: string;
  subtitle?: string | null;
  createdAt: string | null;
};

export type ApprovalSection = {
  id: ApprovalSourceId;
  module: RbacModuleId;
  /** Záložka adminu, kde se položka vyřizuje. */
  tab: string;
  count: number;
  items: ApprovalItem[];
  error?: string | null;
};

type Supabase = ReturnType<typeof getServerSupabase>;
type Row = Record<string, unknown>;

const ITEM_LIMIT = 8;

const SOURCES: Array<{ id: ApprovalSourceId; module: RbacModuleId; tab: string }> = [
  { id: 'applications', module: 'apps', tab: 'apps' },
  { id: 'refunds', module: 'refunds', tab: 'refunds' },
  { id: 'blog', module: 'blog_mod', tab: 'blog_mod' },
  { id: 'comments', module: 'moderation', tab: 'moderation' },
  { id: 'reports', module: 'moderation', tab: 'moderation' },
];

function str(v: unknown) {
  return v == null ? '' : String(v);
}

function rec(v: unknown): Row {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Row) : {};
}

function errMsg(e: unknown) {
  if (e && typeof e === 'object' && 'message' in e) return String((e as { message?: unknown }).message || 'Error');
  return 'Error';
}

async function loadApplications(supabase: Supabase) {
  const res = await supabase
    .from('membership_applications_v2')
    .select('id, created_at, name, email, faculty', { count: 'exact' })
    .eq('status', 'pending')
    .order('created_at', { ascending: true })
    .limit(ITEM_LIMIT);
  if (res.error) throw res.error;
  const items = ((res.data || []) as Row[]).map((r) => ({
    id: str(r.id),
    title: str(r.name) || str(r.email),
    subtitle: [str(r.email), str(r.faculty)].filter(Boolean).join(' • ') || null,
    createdAt: str(r.created_at) || null,
  }));
  return { count: res.count ?? items.length, items };
}

async function loadRefunds(supabase: Supabase) {
  const reqs = await supabase
    .from('admin_logs')
    .select('id, created_at, admin_email, details')
    .eq('action', 'REFUND_REQUEST')
    .order('created_at', { ascending: true })
    .limit(1000);
  if (reqs.error) throw reqs.error;
  const rows = (reqs.data || []) as Row[];
  if (!rows.length) return { count: 0, items: [] };

  // Aktuální stav = poslední REFUND_WORKFLOW pro danou žádost (target_id = id žádosti); bez něj „open“.
  const wf = await supabase
    .from('admin_logs')
    .select('target_id, created_at, details')
    .eq('action', 'REFUND_WORKFLOW')
    .in('target_id', rows.map((r) => str(r.id)))
    .order('created_at', { ascending: false })
    .limit(5000);
  if (wf.error) throw wf.error;
  const statusById = new Map<string, string>();
  for (const w of (wf.data || []) as Row[]) {
    const id = str(w.target_id);
    if (!statusById.has(id)) statusById.set(id, str(rec(w.details).status) || 'open');
  }
  const open = rows.filter((r) => (statusById.get(str(r.id)) || 'open') === 'open');
  return {
    count: open.length,
    items: open.slice(0, ITEM_LIMIT).map((r) => {
      const d = rec(r.details);
      return {
        id: str(r.id),
        title: str(d.eventTitle) || 'Refundace',
        subtitle: [str(rec(d.requester).email) || str(r.admin_email), str(d.reason)].filter(Boolean).join(' • ') || null,
        createdAt: str(r.created_at) || null,
      };
    }),
  };
}

async function loadBlog(supabase: Supabase) {
  const res = await supabase
    .from('student_blog')
    .select('id, created_at, title, author_name, author_email', { count: 'exact' })
    .eq('status', 'pending')
    .order('created_at', { ascending: true })
    .limit(ITEM_LIMIT);
  if (res.error) throw res.error;
  const items = ((res.data || []) as Row[]).map((r) => ({
    id: str(r.id),
    title: str(r.title),
    subtitle: str(r.author_name) || str(r.author_email) || null,
    createdAt: str(r.created_at) || null,
  }));
  return { count: res.count ?? items.length, items };
}

async function loadComments(supabase: Supabase) {
  const res = await supabase
    .from('post_comments')
    .select('id, created_at, body, author_name, author_email', { count: 'exact' })
    .eq('status', 'pending')
    .order('created_at', { ascending: true })
    .limit(ITEM_LIMIT);
  if (res.error) throw res.error;
  const items = ((res.data || []) as Row[]).map((r) => ({
    id: str(r.id),
    title: str(r.body).replace(/\s+/g, ' ').slice(0, 140),
    subtitle: str(r.author_name) || str(r.author_email) || null,
    createdAt: str(r.created_at) || null,
  }));
  return { count: res.count ?? items.length, items };
}

async function loadReports(supabase: Supabase) {
  const res = await supabase
    .from('admin_logs')
    .select('id, created_at, action, details', { count: 'exact' })
    .like('action', 'REPORT:%')
    .or('details->>status.is.null,details->>status.eq.open')
    .order('created_at', { ascending: true })
    .limit(ITEM_LIMIT);
  if (res.error) throw res.error;
  const items = ((res.data || []) as Row[]).map((r) => {
    const d = rec(r.details);
    return {
      id: str(r.id),
      title: str(d.targetLabel) || `${str(d.targetType) || str(r.action).replace(/^REPORT:/, '')} ${str(d.targetId)}`.trim(),
      subtitle: str(d.reason) || null,
      createdAt: str(r.created_at) || null,
    };
  });
  return { count: res.count ?? items.length, items };
}

const LOADERS: Record<ApprovalSourceId, (s: Supabase) => Promise<{ count: number; items: ApprovalItem[] }>> = {
  applications: loadApplications,
  refunds: loadRefunds,
  blog: loadBlog,
  comments: loadComments,
  reports: loadReports,
};

export function visibleApprovalSources(profile: Record<string, unknown> | null | undefined) {
  return SOURCES.filter((s) => hasModulePermission(profile, s.module, 'view'));
}

export async function loadApprovalQueue(profile: Record<string, unknown> | null | undefined, opts?: { countsOnly?: boolean }) {
  const supabase = getServerSupabase();
  const sources = visibleApprovalSources(profile);
  const sections = await Promise.all(
    sources.map(async (src): Promise<ApprovalSection> => {
      try {
        const r = await LOADERS[src.id](supabase);
        return { ...src, count: r.count, items: opts?.countsOnly ? [] : r.items };
      } catch (e) {
        // Chybějící tabulka / výpadek jednoho zdroje nesmí shodit celou frontu.
        return { ...src, count: 0, items: [], error: errMsg(e) };
      }
    }),
  );
  const total = sections.reduce((acc, s) => acc + s.count, 0);
  return { total, sections };
}
