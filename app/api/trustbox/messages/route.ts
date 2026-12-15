import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getDictionary } from '@/lib/get-dictionary';
import { fmt } from '@/lib/format';
import { getServerSupabase } from '@/lib/supabase-server';
import { pendingInfoRequest, TRUSTBOX_INFO_FIELDS, TRUSTBOX_MESSAGE_MAX } from '@/lib/trustbox';
import { encryptJson } from '@/lib/trustbox-crypto';
import { formImages, loadMessages, notifyHandlers, storeImages } from '@/lib/trustbox-server';
import { TB_HEADERS, codeSchema, limit, logFailure, reportByCode, tbError, trustboxGate } from '../shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const answersSchema = z.partialRecord(z.enum(TRUSTBOX_INFO_FIELDS), z.string().trim().max(1000));

/**
 * Odpověď oznamovatele (ADM-004) nebo dobrovolné doplnění údajů na výzvu řešitele (ADM-003).
 * Multipart: code, kind ('message' | 'info_response'), text nebo answers (JSON), images[] (nejvýš 3).
 */
export async function POST(req: Request) {
  const gate = await trustboxGate();
  if (gate) return gate;
  if (!limit(req, 'message', 20, 60 * 60 * 1000)) return tbError('rate_limited', 429);
  if (Number(req.headers.get('content-length') || 0) > 17 * 1024 * 1024) return tbError('file_too_large', 413);
  const form = await req.formData().catch(() => null);
  if (!form) return tbError('invalid_input', 400);
  const code = codeSchema.safeParse(form.get('code'));
  if (!code.success) return tbError('not_found', 404);
  const kind = form.get('kind') === 'info_response' ? 'info_response' : 'message';

  try {
    const report = await reportByCode(code.data);
    if (!report || report.status === 'unverified') return tbError('not_found', 404);
    let body: Record<string, unknown>;
    if (kind === 'info_response') {
      if (!pendingInfoRequest(await loadMessages(report.id))) return tbError('invalid_status', 409);
      let raw: unknown = null;
      try {
        raw = JSON.parse(String(form.get('answers') ?? 'null'));
      } catch {
        raw = null;
      }
      const answers = answersSchema.safeParse(raw);
      if (!answers.success) return tbError('invalid_input', 400);
      const filled = Object.fromEntries(Object.entries(answers.data).filter(([, v]) => typeof v === 'string' && v.trim()));
      body = { answers: filled };
    } else {
      const text = z.string().trim().min(1).max(TRUSTBOX_MESSAGE_MAX).safeParse(form.get('text'));
      if (!text.success) return tbError('invalid_input', 400);
      body = { text: text.data };
    }
    const images = kind === 'message' ? await storeImages(formImages(form)) : [];
    if ('code' in images) return tbError(images.code, 400);

    const supabase = getServerSupabase();
    const { error } = await supabase.from('trustbox_messages').insert({ report_id: report.id, author: 'reporter', kind, body_enc: encryptJson(body), attachments: images });
    if (error) throw error;
    const patch: Record<string, unknown> = { last_reporter_at: new Date().toISOString(), reminded_at: null };
    if (report.status === 'waiting' || report.status === 'resolved') {
      patch.status = 'in_progress';
      patch.resolved_at = null;
    }
    const { error: updateError } = await supabase.from('trustbox_reports').update(patch).eq('id', report.id);
    if (updateError) throw updateError;
    const t = (await getDictionary('cs')).trustboxEmails;
    await notifyHandlers(t.replySubject, fmt(t.replyText, { label: report.label })).catch((e) => logFailure('notify', e));
    return NextResponse.json({ ok: true }, { status: 201, headers: TB_HEADERS });
  } catch (error) {
    logFailure('messages', error);
    return tbError('server_error', 500);
  }
}
