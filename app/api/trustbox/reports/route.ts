import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getDictionary } from '@/lib/get-dictionary';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';
import { CZU_EMAIL_RE, TRUSTBOX_CATEGORIES, TRUSTBOX_MESSAGE_MAX } from '@/lib/trustbox';
import { encryptJson, generateCode, generateLabel, hashCode } from '@/lib/trustbox-crypto';
import { canSendMail, formImages, purgeReports, storeImages } from '@/lib/trustbox-server';
import { sendMail } from '@/lib/mailer';
import { fmt } from '@/lib/format';
import { TB_HEADERS, limit, logFailure, tbError, trustboxGate } from '../shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  category: z.enum(TRUSTBOX_CATEGORIES),
  message: z.string().trim().min(10).max(TRUSTBOX_MESSAGE_MAX),
  email: z.string().trim().toLowerCase().max(254).regex(CZU_EMAIL_RE),
  consent: z.literal('true'),
  lang: z.enum(['cs', 'en']),
});

/**
 * Nový podnět (ADM-003). E-mail *.czu.cz se použije jen k odeslání přístupového kódu a do DB se nezapíše.
 * Kód je zároveň ověřením: podnět uvidí řešitelé až po jeho prvním otevření, neotevřený se po 24 h smaže.
 */
export async function POST(req: Request) {
  const gate = await trustboxGate();
  if (gate) return gate;
  if (!limit(req, 'submit', 3, 60 * 60 * 1000) || !rateLimit('trustbox:submit:global', 60, 60 * 60 * 1000).ok) return tbError('rate_limited', 429);
  if (Number(req.headers.get('content-length') || 0) > 17 * 1024 * 1024) return tbError('file_too_large', 413);
  if (!canSendMail()) return tbError('mail_not_configured', 503);

  const form = await req.formData().catch(() => null);
  if (!form) return tbError('invalid_input', 400);
  // Honeypot: bot dostane stejnou odpověď jako člověk.
  if (String(form.get('website') ?? '')) return NextResponse.json({ ok: true }, { status: 201, headers: TB_HEADERS });
  const parsed = schema.safeParse({
    category: form.get('category'),
    message: form.get('message'),
    email: form.get('email'),
    consent: form.get('consent'),
    lang: form.get('lang'),
  });
  if (!parsed.success) return tbError('invalid_input', 400);
  const input = parsed.data;

  let reportId: string | null = null;
  try {
    const images = await storeImages(formImages(form));
    if ('code' in images) return tbError(images.code, 400);
    const supabase = getServerSupabase();
    const code = generateCode();
    const { data: report, error } = await supabase
      .from('trustbox_reports')
      .insert({ code_hash: hashCode(code), category: input.category, label: generateLabel() })
      .select('id, created_at')
      .single();
    if (error) throw error;
    reportId = report.id as string;
    // První zpráva má čas zaokrouhlený na hodinu stejně jako podnět.
    const { error: msgError } = await supabase
      .from('trustbox_messages')
      .insert({ report_id: reportId, author: 'reporter', kind: 'message', body_enc: encryptJson({ text: input.message }), attachments: images, created_at: report.created_at });
    if (msgError) throw msgError;

    const t = (await getDictionary(input.lang)).trustboxEmails;
    const link = `${getPublicBaseUrl()}/${input.lang}/schranka-duvery/podnet#kod=${code}`;
    await sendMail({ to: [input.email], subject: t.codeSubject, text: fmt(t.codeText, { code, link }), allowDirect: true });
    return NextResponse.json({ ok: true }, { status: 201, headers: TB_HEADERS });
  } catch (error) {
    logFailure('reports', error);
    if (reportId) await purgeReports([reportId]).catch(() => undefined);
    return tbError('server_error', 500);
  }
}
