import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { mailcow, mailcowConfigured } from '@/lib/mailcow';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const email = z.string().trim().toLowerCase().email().max(200);
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('mailbox'), local_part: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,60}$/), domain: z.literal('pupen.org'), name: z.string().trim().min(1).max(120) }).strict(),
  z.object({ action: z.literal('mailbox_active'), address: email, active: z.boolean() }).strict(),
  z.object({ action: z.literal('alias'), address: email, goto: z.array(email).min(1).max(30) }).strict(),
  z.object({ action: z.literal('alias_delete'), id: z.number().int().positive() }).strict(),
]);

/** Schránky a aliasy v Mailcow (COM-005/006). Jen superadmin: jde o přístup k poště spolku. */
async function guard(req: Request) {
  const ctx = await requireModulePermission(req, 'newsletter', 'edit');
  return ctx.profile.role === 'superadmin' ? ctx : null;
}

export async function GET(req: Request) {
  try {
    if (!(await guard(req))) return jsonError('forbidden', 403);
    if (!mailcowConfigured()) return jsonError('not_configured', 409);
    const [mailboxes, aliases] = await Promise.all([
      mailcow<{ username: string; name: string; active: number | string }[]>('get/mailbox/all'),
      mailcow<{ id: number; address: string; goto: string }[]>('get/alias/all'),
    ]);
    return NextResponse.json(
      { mailboxes: mailboxes.map((m) => ({ address: m.username, name: m.name, active: String(m.active) === '1' })), aliases: aliases.map((a) => ({ id: a.id, address: a.address, goto: a.goto })) },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return authErrorResponse(error, 'admin/pr/mail');
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await guard(req);
    if (!ctx) return jsonError('forbidden', 403);
    if (!mailcowConfigured()) return jsonError('not_configured', 409);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const body = parsed.data;
    let password: string | undefined;
    if (body.action === 'mailbox') {
      // Heslo vytvoří server a ukáže se jen jednou.
      password = `${randomBytes(12).toString('base64url')}aA1!`;
      await mailcow('add/mailbox', { local_part: body.local_part, domain: body.domain, name: body.name, password, password2: password, quota: '2048', active: '1', force_pw_update: '1' });
    } else if (body.action === 'mailbox_active') {
      await mailcow('edit/mailbox', { items: [body.address], attr: { active: body.active ? '1' : '0' } });
    } else if (body.action === 'alias') {
      await mailcow('add/alias', { address: body.address, goto: body.goto.join(','), active: '1' });
    } else {
      await mailcow('delete/alias', [String(body.id)]);
    }
    await logAdminAction(ctx, { action: `pr.${body.action}`, targetType: 'mailcow', targetId: 'address' in body ? body.address : body.action });
    return NextResponse.json({ ok: true, password }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/pr/mail');
  }
}
