import { z } from 'zod';
import { readJson } from '@/lib/admin-content-server';
import { readImage } from '@/lib/trustbox-server';
import { TB_HEADERS, codeSchema, limit, logFailure, reportByCode, tbError, trustboxGate } from '../shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({ code: codeSchema, message_id: z.string().uuid(), index: z.number().int().min(0).max(2) });

/** Dešifrovaný obrázek z vlákna pro oznamovatele (kód v těle POST). */
export async function POST(req: Request) {
  const gate = await trustboxGate();
  if (gate) return gate;
  if (!limit(req, 'attachment', 60, 10 * 60 * 1000)) return tbError('rate_limited', 429);
  const parsed = schema.safeParse(await readJson(req));
  if (!parsed.success) return tbError('not_found', 404);
  try {
    const report = await reportByCode(parsed.data.code);
    if (!report || report.status === 'unverified') return tbError('not_found', 404);
    const image = await readImage(parsed.data.message_id, report.id, parsed.data.index);
    if (!image) return tbError('not_found', 404);
    return new Response(new Uint8Array(image), { headers: { ...TB_HEADERS, 'Content-Type': 'image/jpeg', 'Content-Disposition': 'inline' } });
  } catch (error) {
    logFailure('attachments', error);
    return tbError('server_error', 500);
  }
}
