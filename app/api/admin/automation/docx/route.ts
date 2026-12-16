import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireModulePermission } from '@/lib/auth';
import { docxToMarkdown } from '@/lib/docx';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Word podklad → Markdown pro editor článku (AUT-046). Soubor se neukládá. */
export async function POST(req: Request) {
  try {
    await requireModulePermission(req, 'automation', 'edit');
    const file = (await req.formData().catch(() => null))?.get('file');
    if (!(file instanceof File) || file.size > 8 * 1024 * 1024) return jsonError('invalid', 400);
    let markdown: string | null = null;
    try {
      markdown = docxToMarkdown(Buffer.from(await file.arrayBuffer()));
    } catch {
      markdown = null;
    }
    if (markdown === null) return jsonError('invalid', 400);
    return NextResponse.json({ markdown: markdown.slice(0, 100_000) }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/automation');
  }
}
