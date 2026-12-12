import { NextResponse } from 'next/server';
import { getBearerToken, getEffectiveProfileByToken, requireUser } from '@/lib/server-auth';
import { guardPublicJsonPost } from '@/lib/public-post-guard';
import { getServerSupabase } from '@/lib/supabase-server';
import { logGdprRequest } from '@/lib/security/consent-log';
import { anonymizeUserAccount } from '@/lib/gdpr/erase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CONFIRM_WORDS = new Set(['SMAZAT', 'DELETE']);

/** POST { confirm: 'SMAZAT' | 'DELETE' } – samoobslužná anonymizace účtu přihlášeného uživatele a odhlášení. */
export async function POST(req: Request) {
  try {
    const user = await requireUser(req);
    const token = getBearerToken(req) as string;
    const g = await guardPublicJsonPost(req, {
      keyPrefix: `gdpr_erase:${user.id}`,
      windowMs: 24 * 60 * 60 * 1000,
      max: 3,
      honeypot: false,
      tooManyMessage: 'Příliš mnoho požadavků. Zkuste to prosím později.',
    });
    if (!g.ok) return g.response;
    const confirm = String((g.body as Record<string, unknown> | null)?.confirm || '').trim().toUpperCase();
    if (!CONFIRM_WORDS.has(confirm)) return NextResponse.json({ error: 'CONFIRMATION_REQUIRED' }, { status: 400 });

    // Správce nesmí smazat sám sebe (riziko ztráty správy); řeší se předáním rolí a žádostí jinému správci.
    const { profile } = await getEffectiveProfileByToken(token);
    if (profile?.has_admin_access || profile?.can_manage_admins) return NextResponse.json({ error: 'ADMIN_ACCOUNT' }, { status: 403 });

    const result = await anonymizeUserAccount(user.id, user.email || null);
    await logGdprRequest({ userId: user.id, email: null, type: 'delete', done: true });
    try {
      await getServerSupabase().from('admin_logs').insert([
        { admin_email: 'gdpr@system', admin_name: 'GDPR', action: 'GDPR_ACCOUNT_ANONYMIZED', target_id: user.id, details: { warnings: result.warnings } },
      ]);
    } catch {}
    // Zneplatnit všechny relace uživatele.
    try {
      await getServerSupabase().auth.admin.signOut(token, 'global');
    } catch {}

    return NextResponse.json({ ok: true, signedOut: true });
  } catch (e: any) {
    const status = e?.message === 'Unauthorized' ? 401 : e?.message === 'Forbidden' ? 403 : 500;
    return NextResponse.json({ error: status === 500 ? 'Error' : e.message }, { status });
  }
}
