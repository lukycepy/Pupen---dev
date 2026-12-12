import { requireModulePermission } from '@/lib/server-auth';
import { rateLimit } from '@/lib/rate-limit';
import { badRequest, routeError } from '@/lib/http/route-error';
import { writeAdminAudit } from '@/lib/admin-audit';
import { SCHEDULE_CATEGORIES, SCHEDULE_SCOPES, STUDY_FORMS } from '@/lib/schedule/pdf-extract';
import { importScheduleRows, type ImportRow } from '@/lib/schedule/import-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_ROWS = 600;

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '') || null;
const isDate = (v: unknown): v is string =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);
const oneOf = (v: unknown, list: readonly string[]) => typeof v === 'string' && list.includes(v);

function parseRow(raw: unknown): ImportRow | null {
  const r = (raw || {}) as Record<string, unknown>;
  const title = text(r.title, 240);
  const end = r.end_date || null;
  if (!title || !isDate(r.start_date)) return null;
  if (end !== null && (!isDate(end) || end < r.start_date)) return null;
  if (!oneOf(r.category, SCHEDULE_CATEGORIES) || !oneOf(r.scope, SCHEDULE_SCOPES) || !oneOf(r.study_form, STUDY_FORMS)) return null;
  return {
    title,
    title_en: text(r.title_en, 240),
    start_date: r.start_date,
    end_date: end === r.start_date ? null : (end as string | null),
    category: r.category as string,
    scope: r.scope as string,
    study_form: r.study_form as string,
    academic_year: text(r.academic_year, 20),
    source_document: text(r.source_document, 200),
    location: text(r.location, 500),
  };
}

/** POST { rows, mode: 'skip' | 'update' } – uloží termíny z náhledu PDF bez duplicit. */
export async function POST(req: Request) {
  try {
    const { user } = await requireModulePermission(req, 'schedule', 'edit');
    const rl = await rateLimit({ bucket: 'admin_schedule_import', key: user.id, windowMs: 10 * 60_000, max: 30 });
    if (!rl.ok) return Response.json({ error: 'TOO_MANY_REQUESTS' }, { status: 429 });

    const body = (await req.json().catch(() => null)) as { rows?: unknown; mode?: unknown } | null;
    if (!Array.isArray(body?.rows) || !body.rows.length || body.rows.length > MAX_ROWS) return badRequest('INVALID_ROWS');
    const rows = body.rows.map(parseRow);
    if (rows.some((r) => !r)) return badRequest('INVALID_ROWS');
    const mode = body.mode === 'update' ? 'update' : 'skip';

    const result = await importScheduleRows(rows as ImportRow[], mode);
    await writeAdminAudit({ adminEmail: user.email, action: 'schedule_import', details: { mode, ...result } });
    return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return routeError(e);
  }
}
