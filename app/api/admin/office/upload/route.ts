import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import sharp from 'sharp';
import { extractText, getDocumentProxy } from 'unpdf';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { uuidSchema } from '@/lib/admin-content-server';
import { compressPdf } from '@/lib/pdf-tools';
import { SIGNER_KEY, loadSigner, uploadFile } from '@/lib/office-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const TYPES: Record<string, string> = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', svg: 'image/svg+xml', zip: 'application/zip', ttf: 'font/ttf', otf: 'font/otf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

/** Nová verze dokumentu (DOC-008) s indexací textu PDF (DOC-022), nebo obrázek podpisu (DOC-016). */
export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'office', 'edit');
    if (Number(req.headers.get('content-length') || 0) > 26_000_000) return jsonError('file_too_large', 413);
    const form = await req.formData().catch(() => null);
    const file = form?.get('file');
    if (!(file instanceof File)) return jsonError('invalid_input', 400);
    const bytes = Buffer.from(await file.arrayBuffer());
    const db = getServerSupabase();

    if (form?.get('signature')) {
      if (ctx.profile.role !== 'superadmin') return jsonError('forbidden', 403);
      const png = await sharp(bytes).resize({ width: 600, withoutEnlargement: true }).png().toBuffer().catch(() => null);
      if (!png) return jsonError('invalid_input', 415);
      const path = `signature/${randomUUID()}.png`;
      await uploadFile(path, png, 'image/png');
      const { error } = await db.from('site_settings').upsert({ key: SIGNER_KEY, value: { ...(await loadSigner()), signature_path: path }, is_public: false }, { onConflict: 'key' });
      if (error) throw error;
    } else {
      const id = String(form?.get('file_id') ?? '');
      const ext = file.name.toLowerCase().split('.').pop() ?? '';
      if (!uuidSchema.safeParse(id).success || !TYPES[ext]) return jsonError('invalid_input', 415);
      const current = await db.from('doc_files').select('version').eq('id', id).maybeSingle();
      if (current.error) throw current.error;
      if (!current.data) return jsonError('not_found', 404);
      const version = Number(current.data.version) + 1;
      const path = `files/${id}/${randomUUID()}.${ext}`;
      const stored = ext === 'pdf' ? await compressPdf(bytes) : bytes;
      await uploadFile(path, stored, TYPES[ext]);
      const inserted = await db.from('doc_versions').insert({ file_id: id, version, path, filename: file.name.slice(0, 200), size: stored.length, note: String(form?.get('note') ?? '').slice(0, 500), created_by: ctx.user.id });
      if (inserted.error) throw inserted.error;
      let searchText = '';
      if (ext === 'pdf') {
        try {
          const { text } = await extractText(await getDocumentProxy(new Uint8Array(bytes)), { mergePages: true });
          searchText = text.replace(/\s+/g, ' ').slice(0, 100_000);
        } catch {
          // Poškozené nebo šifrované PDF se uloží bez indexace.
        }
      }
      const { error } = await db.from('doc_files').update({ version, search_text: searchText }).eq('id', id);
      if (error) throw error;
    }
    await logAdminAction(ctx, { action: 'office.upload', targetType: 'office', targetId: String(form?.get('file_id') ?? 'signature') });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/office/upload');
  }
}
