import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { BULK_MAX, parseBulkUsers } from '@/lib/bulk-users';
import { sendMail } from '@/lib/mailer';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { ROLES, roleRank } from '@/lib/rbac';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z
  .object({
    text: z.string().max(40_000),
    role: z.enum(ROLES),
    membership: z.enum(['none', 'regular']),
    lang: z.enum(['cs', 'en']),
    dry_run: z.boolean(),
  })
  .strict();

const MAIL = {
  cs: { subject: 'Pupen: byl ti vytvořen účet', body: (name: string, url: string) => `Ahoj ${name},\n\nsprávce webu Pupen ti vytvořil účet. Heslo si nastavíš tady: ${url}\n(zadej tento e-mail a pošleme ti odkaz pro nové heslo).\n\nPupen` },
  en: { subject: 'Pupen: your account was created', body: (name: string, url: string) => `Hi ${name},\n\nan administrator of the Pupen website created an account for you. Set your password here: ${url}\n(enter this e-mail and we will send you a link for a new password).\n\nPupen` },
} as const;

/**
 * Hromadné přidání uživatelů (pozvání). Vložený seznam „e-mail;Jméno Příjmení“, výchozí role a členství.
 * Jen admin / superadmin s oprávněním users/edit; roli lze přidělit jen nižší než vlastní (superadmin libovolnou).
 * `dry_run` jen zkontroluje řádky. Účet vznikne s náhodným heslem, uživatel si ho nastaví přes obnovu hesla.
 */
export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'users', 'edit');
    if (roleRank(ctx.profile.role) < roleRank('admin')) return jsonError('forbidden', 403);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const b = parsed.data;
    const isSuper = ctx.profile.role === 'superadmin';
    if (!isSuper && roleRank(b.role) >= roleRank(ctx.profile.role)) return jsonError('role_hierarchy', 403);
    if (b.role === 'superadmin' && !isSuper) return jsonError('superadmin_only', 403);
    const rows = parseBulkUsers(b.text);
    if (!rows.length || rows.length > BULK_MAX) return jsonError('invalid_input', 400);
    if (b.dry_run) return NextResponse.json({ rows }, { headers: NO_STORE_HEADERS });
    if (!rateLimit(`users-bulk:${ctx.user.id}`, 5, 3_600_000).ok) return jsonError('rate_limited', 429);

    const db = getServerSupabase();
    const url = `${getPublicBaseUrl()}/${b.lang}/obnova-hesla`;
    const results: { email: string; status: 'created' | 'exists' | 'invalid' | 'failed' }[] = [];
    for (const row of rows) {
      if (row.error) {
        results.push({ email: row.email, status: 'invalid' });
        continue;
      }
      const created = await db.auth.admin.createUser({ email: row.email, password: randomBytes(24).toString('base64url'), email_confirm: true, user_metadata: { full_name: row.full_name } });
      if (created.error || !created.data.user) {
        results.push({ email: row.email, status: /already|registered|exists/i.test(created.error?.message ?? '') ? 'exists' : 'failed' });
        continue;
      }
      const id = created.data.user.id;
      const patch: Record<string, unknown> = { full_name: row.full_name, role: b.role };
      if (b.membership === 'regular') Object.assign(patch, { is_member: true, membership_status: 'member', member_since: new Date().toISOString().slice(0, 10) });
      const { error } = await db.from('profiles').update(patch).eq('id', id);
      if (error) {
        results.push({ email: row.email, status: 'failed' });
        continue;
      }
      await sendMail({ to: [row.email], subject: MAIL[b.lang].subject, text: MAIL[b.lang].body(row.full_name, url), retry: true }).catch(() => undefined);
      results.push({ email: row.email, status: 'created' });
    }
    const count = (s: string) => results.filter((r) => r.status === s).length;
    await logAdminAction(ctx, { action: 'users.bulk_invited', targetType: 'profile', details: { role: b.role, membership: b.membership, created: count('created'), exists: count('exists'), invalid: count('invalid'), failed: count('failed') } });
    return NextResponse.json({ results }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/users/bulk');
  }
}
