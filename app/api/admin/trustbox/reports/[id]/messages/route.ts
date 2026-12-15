import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction } from '@/lib/auth';
import { uuidSchema } from '@/lib/admin-content-server';
import { getServerSupabase } from '@/lib/supabase-server';
import { TRUSTBOX_INFO_FIELDS, TRUSTBOX_MESSAGE_MAX } from '@/lib/trustbox';
import { encryptJson } from '@/lib/trustbox-crypto';
import { formImages, requireTrustboxHandler, storeImages } from '@/lib/trustbox-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

/**
 * Odpověď řešitele (ADM-004) nebo výzva k dobrovolnému doplnění údajů (ADM-003, kind = info_request + fields).
 * Oznamovatel nemá uložený e-mail, odpověď uvidí při dalším otevření vlákna svým kódem.
 */
export async function POST(req: Request, { params }: Params) {
  try {
    const ctx = await requireTrustboxHandler(req, 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    if (Number(req.headers.get('content-length') || 0) > 17 * 1024 * 1024) return jsonError('file_too_large', 413);
    const form = await req.formData().catch(() => null);
    if (!form) return jsonError('invalid_input', 400);
    const kind = form.get('kind') === 'info_request' ? 'info_request' : 'message';
    const text = z.string().trim().max(TRUSTBOX_MESSAGE_MAX).safeParse(form.get('text') ?? '');
    if (!text.success) return jsonError('invalid_input', 400);
    let fields: string[] = [];
    if (kind === 'info_request') {
      let raw: unknown = null;
      try {
        raw = JSON.parse(String(form.get('fields') ?? '[]'));
      } catch {
        raw = null;
      }
      const parsed = z.array(z.enum(TRUSTBOX_INFO_FIELDS)).min(1).max(TRUSTBOX_INFO_FIELDS.length).safeParse(raw);
      if (!parsed.success) return jsonError('invalid_input', 400);
      fields = [...new Set(parsed.data)];
    } else if (!text.data) return jsonError('invalid_input', 400);

    const supabase = getServerSupabase();
    const { data: report, error: loadError } = await supabase.from('trustbox_reports').select('status').eq('id', id).neq('status', 'unverified').maybeSingle();
    if (loadError) throw loadError;
    if (!report) return jsonError('not_found', 404);
    const images = kind === 'message' ? await storeImages(formImages(form)) : [];
    if ('code' in images) return jsonError(images.code, 400);
    const body = kind === 'info_request' ? { text: text.data, fields } : { text: text.data };
    const { error } = await supabase.from('trustbox_messages').insert({ report_id: id, author: 'staff', kind, body_enc: encryptJson(body), attachments: images });
    if (error) throw error;
    const { error: updateError } = await supabase
      .from('trustbox_reports')
      .update({ last_staff_at: new Date().toISOString(), status: kind === 'info_request' ? 'waiting' : report.status === 'new' ? 'in_progress' : report.status })
      .eq('id', id);
    if (updateError) throw updateError;
    await logAdminAction(ctx, { action: 'trustbox.message_sent', targetType: 'trustbox_report', targetId: id, details: { kind, images: images.length, fields } });
    return NextResponse.json({ ok: true }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/trustbox/reports/[id]/messages');
  }
}
