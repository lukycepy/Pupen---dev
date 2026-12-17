import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireUser, type AuthContext } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { ModuleHidden, assertMemberModule, loadMemberProfile } from '@/lib/members-server';
import { rateLimit } from '@/lib/rate-limit';
import { hasModulePermission } from '@/lib/rbac';
import { getServerSupabase } from '@/lib/supabase-server';
import { COMMENT_MAX } from '@/lib/voting';
import { displayName } from '@/lib/real-name';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Diskuze pod hlasovacím bodem (VOT-025): jen členové a správci hlasování, jen u bodu se zapnutou diskuzí ve schůzi,
 * která není koncept. Psát jde jen do uzavření bodu. Komentáře jsou podepsané, na tajnost hlasu nemají vliv.
 */
async function access(req: Request) {
  const ctx: AuthContext = await requireUser(req);
  await assertMemberModule(ctx, 'voting');
  const moderator = hasModulePermission(ctx.profile, 'voting', 'edit');
  const member = await loadMemberProfile(ctx.user.id);
  const allowed = moderator || (member.is_member && ctx.profile.is_active);
  return { ctx, moderator, allowed };
}

async function openQuestion(id: string) {
  const { data, error } = await getServerSupabase().from('voting_questions').select('status, discussion_enabled, session:voting_sessions!inner(status)').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!data || !data.discussion_enabled) return null;
  const session = data.session as unknown as { status: string };
  if (session.status === 'draft') return null;
  return { writable: (data.status === 'pending' || data.status === 'open') && (session.status === 'active' || session.status === 'paused') };
}

export async function GET(req: Request) {
  try {
    const { ctx, moderator, allowed } = await access(req);
    const id = new URL(req.url).searchParams.get('question') || '';
    const question = allowed && uuidSchema.safeParse(id).success ? await openQuestion(id) : null;
    if (!question) return jsonError('not_found', 404);
    const supabase = getServerSupabase();
    const { data, error } = await supabase.from('voting_comments').select('id, user_id, body, created_at').eq('question_id', id).order('created_at').limit(200);
    if (error) throw error;
    const ids = [...new Set((data ?? []).map((c) => c.user_id as string))];
    const profiles = ids.length ? await supabase.from('profiles').select('id, full_name, username').in('id', ids) : { data: [], error: null };
    if (profiles.error) throw profiles.error;
    const names = new Map((profiles.data ?? []).map((p) => [p.id as string, displayName(p as Parameters<typeof displayName>[0])]));
    return NextResponse.json(
      {
        writable: question.writable,
        items: (data ?? []).map((c) => ({ id: c.id, body: c.body, created_at: c.created_at, author: names.get(c.user_id as string) ?? '—', can_delete: moderator || c.user_id === ctx.user.id })),
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    if (error instanceof ModuleHidden) return jsonError('not_found', 404);
    return authErrorResponse(error, 'voting/comments');
  }
}

const Body = z.object({ question_id: uuidSchema, body: z.string().trim().min(1).max(COMMENT_MAX) }).strict();

export async function POST(req: Request) {
  try {
    const { ctx, allowed } = await access(req);
    if (!rateLimit(`voting-comment:${ctx.user.id}`, 10, 60_000).ok) return jsonError('rate_limited', 429);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const question = allowed ? await openQuestion(parsed.data.question_id) : null;
    if (!question) return jsonError('not_found', 404);
    if (!question.writable) return jsonError('question_not_open', 409);
    const { error } = await getServerSupabase().from('voting_comments').insert({ question_id: parsed.data.question_id, user_id: ctx.user.id, body: parsed.data.body });
    if (error) throw error;
    return NextResponse.json({ ok: true }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    if (error instanceof ModuleHidden) return jsonError('not_found', 404);
    return authErrorResponse(error, 'voting/comments');
  }
}

export async function DELETE(req: Request) {
  try {
    const { ctx, moderator } = await access(req);
    const id = new URL(req.url).searchParams.get('id') || '';
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    let query = getServerSupabase().from('voting_comments').delete().eq('id', id);
    if (!moderator) query = query.eq('user_id', ctx.user.id);
    const { data, error } = await query.select('id, user_id').maybeSingle();
    if (error) throw error;
    if (!data) return jsonError('not_found', 404);
    if (data.user_id !== ctx.user.id) await logAdminAction(ctx, { action: 'voting_comment.deleted', targetType: 'voting_comment', targetId: id });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    if (error instanceof ModuleHidden) return jsonError('not_found', 404);
    return authErrorResponse(error, 'voting/comments');
  }
}
