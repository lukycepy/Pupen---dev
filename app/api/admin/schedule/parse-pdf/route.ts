import { requireModulePermission } from '@/lib/server-auth';
import { rateLimit } from '@/lib/rate-limit';
import { routeError } from '@/lib/http/route-error';
import { extractText, getDocumentProxy } from 'unpdf';
import { parseScheduleText } from '@/lib/schedule/pdf-extract';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BYTES = 15 * 1024 * 1024;

/** POST (multipart, pole `file`) – vytěží termíny z PDF harmonogramu a vrátí náhled (nic neukládá). */
export async function POST(req: Request) {
  try {
    const { user } = await requireModulePermission(req, 'schedule', 'edit');
    const rl = await rateLimit({ bucket: 'admin_schedule_parse_pdf', key: user.id, windowMs: 10 * 60_000, max: 20 });
    if (!rl.ok) return Response.json({ error: 'TOO_MANY_REQUESTS' }, { status: 429 });

    const form = await req.formData().catch(() => null);
    const file = form?.get('file');
    if (!file || typeof file === 'string') return Response.json({ error: 'MISSING_FILE' }, { status: 400 });
    if (file.size > MAX_BYTES) return Response.json({ error: 'FILE_TOO_LARGE' }, { status: 413 });
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.length < 5 || String.fromCharCode(...bytes.slice(0, 5)) !== '%PDF-') {
      return Response.json({ error: 'NOT_A_PDF' }, { status: 415 });
    }
    const fileName = String(file.name || 'harmonogram.pdf').slice(0, 200);
    const pdf = await getDocumentProxy(bytes);
    const { text } = await extractText(pdf, { mergePages: false });
    const result = parseScheduleText(text, fileName);
    return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return routeError(e);
  }
}
