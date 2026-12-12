import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/server-auth';
import { guardPublicGet } from '@/lib/public-post-guard';
import { getServerSupabase } from '@/lib/supabase-server';
import { logGdprRequest } from '@/lib/security/consent-log';
import { collectPersonalData, renderPersonalDataPdf } from '@/lib/gdpr/export';

/** Samoobslužný export (čl. 15/20 GDPR). Vždy jen data ověřeného uživatele z tokenu – žádný userId z požadavku. */
export async function handleGdprExport(req: Request, forced?: 'json' | 'pdf') {
  try {
    const user = await requireUser(req);
    const format = forced || (new URL(req.url).searchParams.get('format') === 'pdf' ? 'pdf' : 'json');
    const g = await guardPublicGet(req, {
      keyPrefix: `gdpr_export:${user.id}`,
      windowMs: 60 * 60 * 1000,
      max: 10,
      tooManyMessage: 'Příliš mnoho požadavků. Zkuste to prosím později.',
    });
    if (!g.ok) return g.response;

    const data = await collectPersonalData(user.id, user.email || null);
    try {
      await getServerSupabase().from('admin_logs').insert([
        { admin_email: user.email || 'system', admin_name: 'GDPR Export', action: 'EXPORT_DOWNLOAD', target_id: user.id, details: { format, type: 'gdpr_self' } },
      ]);
    } catch {}
    await logGdprRequest({ userId: user.id, email: user.email, type: 'export', done: true });

    const date = data.exportedAt.slice(0, 10);
    const headers = { 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="pupen_gdpr_export_${date}.${format}"` };
    if (format === 'pdf') {
      const pdf = await renderPersonalDataPdf(data);
      return new NextResponse(Buffer.from(pdf), { status: 200, headers: { ...headers, 'Content-Type': 'application/pdf' } });
    }
    return new Response(JSON.stringify(data, null, 2), { status: 200, headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' } });
  } catch (e: any) {
    const status = e?.message === 'Unauthorized' ? 401 : e?.message === 'Forbidden' ? 403 : 500;
    return NextResponse.json({ error: status === 500 ? 'Error' : e.message }, { status });
  }
}
