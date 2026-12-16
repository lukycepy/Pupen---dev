import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import sharp from 'sharp';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireUser } from '@/lib/auth';
import { adminToolsOn, notify } from '@/lib/admin-tools-server';
import { isStaff } from '@/lib/rbac';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Nahlášení chyby z administrace (ADM-047): URL, role, prohlížeč a volitelný screenshot. */
export async function POST(req: Request) {
  try {
    const ctx = await requireUser(req);
    if (!isStaff(ctx.profile)) return jsonError('forbidden', 403);
    if (!(await adminToolsOn())) return jsonError('not_found', 404);
    if (!rateLimit(`bug:${ctx.user.id}`, 10, 3_600_000).ok) return jsonError('rate_limited', 429);
    const form = await req.formData().catch(() => null);
    const body = String(form?.get('body') ?? '').trim();
    if (body.length < 3 || body.length > 2000) return jsonError('invalid', 400);
    const db = getServerSupabase();
    let screenshot: string | null = null;
    const file = form?.get('file');
    if (file instanceof File && file.size) {
      if (file.size > 5 * 1024 * 1024) return jsonError('invalid', 400);
      // Překódování zahodí metadata a odmítne cokoli, co není obrázek.
      const image = await sharp(Buffer.from(await file.arrayBuffer())).resize({ width: 1920, withoutEnlargement: true }).png().toBuffer().catch(() => null);
      if (!image) return jsonError('invalid', 400);
      screenshot = `${randomUUID()}.png`;
      const up = await db.storage.from('bug-screenshots').upload(screenshot, image, { contentType: 'image/png' });
      if (up.error) throw up.error;
    }
    const { error } = await db.from('bug_reports').insert({ user_id: ctx.user.id, url: String(form?.get('url') ?? '').slice(0, 300), role: ctx.profile.role, agent: (req.headers.get('user-agent') ?? '').slice(0, 300), body, screenshot });
    if (error) throw error;
    const admins = await db.from('profiles').select('id').eq('role', 'superadmin').eq('is_active', true);
    await notify((admins.data ?? []).map((a) => a.id as string), 'Nová chyba na webu', '/cs/admin');
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/bug');
  }
}
