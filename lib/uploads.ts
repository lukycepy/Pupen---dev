import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { compressPdf } from '@/lib/pdf-tools';
import { ASSETS_BUCKET, IMAGE_MAX_BYTES, IMAGE_MIME_TYPES } from '@/lib/block-page';
import { getServerSupabase } from '@/lib/supabase-server';

/**
 * Nahrávání souborů Modulu 2 (volat jen po requireModulePermission).
 * Obrázky (CUST-002, SEC-019): jen JPEG/PNG/WebP do 5 MB, kontrola skutečného formátu a překódování přes sharp,
 * čímž se zahodí EXIF (GPS, model telefonu…). PDF: kontrola hlavičky %PDF-, do 15 MB.
 */
export const DOCUMENTS_BUCKET = 'public-documents';
export const PDF_MAX_BYTES = 15 * 1024 * 1024;
const MULTIPART_OVERHEAD = 64 * 1024;
const MAX_DIMENSION = 2000;
const FORMATS = { 'image/jpeg': { format: 'jpeg', ext: 'jpg' }, 'image/png': { format: 'png', ext: 'png' }, 'image/webp': { format: 'webp', ext: 'webp' } } as const;

export type PrivateUploadResult = { ok: true; path: string; size: number } | { ok: false; code: 'invalid_input' | 'invalid_file' | 'file_too_large'; status: number };

export type UploadResult = { ok: true; url: string; size: number; type: string } | { ok: false; code: 'invalid_input' | 'invalid_image' | 'invalid_file' | 'file_too_large'; status: number };

async function readFile(req: Request, maxBytes: number): Promise<File | UploadResult> {
  if (Number(req.headers.get('content-length') || 0) > maxBytes + MULTIPART_OVERHEAD) return { ok: false, code: 'file_too_large', status: 413 };
  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) return { ok: false, code: 'invalid_input', status: 400 };
  if (file.size > maxBytes) return { ok: false, code: 'file_too_large', status: 413 };
  return file;
}

export async function uploadImage(req: Request, folder: string): Promise<UploadResult> {
  const file = await readFile(req, IMAGE_MAX_BYTES);
  if (!(file instanceof File)) return file;
  const mime = IMAGE_MIME_TYPES.find((type) => type === file.type);
  if (!mime) return { ok: false, code: 'invalid_image', status: 400 };
  const { format } = FORMATS[mime];

  let output: Buffer;
  let thumb: Buffer;
  try {
    const image = sharp(Buffer.from(await file.arrayBuffer()));
    if ((await image.metadata()).format !== format) return { ok: false, code: 'invalid_image', status: 400 };
    // rotate() aplikuje orientaci z EXIF, výstup pak žádná metadata nenese (sharp je bez withMetadata() zahazuje).
    output = await image.rotate().resize({ width: MAX_DIMENSION, height: MAX_DIMENSION, fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
    thumb = await sharp(output).resize({ width: 960, withoutEnlargement: true }).webp({ quality: 75 }).toBuffer();
  } catch {
    return { ok: false, code: 'invalid_image', status: 400 };
  }
  if (output.length > IMAGE_MAX_BYTES) return { ok: false, code: 'file_too_large', status: 413 };

  // Koncovka .w.webp říká, že vedle leží i miniatura .w.thumb.webp (viz thumbUrl).
  const name = `${folder}/${randomUUID()}`;
  const bucket = getServerSupabase().storage.from(ASSETS_BUCKET);
  for (const [path, data] of [[`${name}.w.thumb.webp`, thumb], [`${name}.w.webp`, output]] as const) {
    const { error } = await bucket.upload(path, data, { contentType: 'image/webp', cacheControl: '86400', upsert: false });
    if (error) throw error;
  }
  return { ok: true, url: bucket.getPublicUrl(`${name}.w.webp`).data.publicUrl, size: output.length, type: 'image/webp' };
}

async function readPdf(req: Request): Promise<Buffer | { ok: false; code: 'invalid_input' | 'invalid_file' | 'file_too_large'; status: number }> {
  const file = await readFile(req, PDF_MAX_BYTES);
  if (!(file instanceof File)) {
    if (file.ok) return { ok: false, code: 'invalid_input', status: 400 };
    return { ok: false, code: file.code === 'invalid_image' ? 'invalid_file' : file.code, status: file.status };
  }
  if (file.type !== 'application/pdf') return { ok: false, code: 'invalid_file', status: 400 };
  const buffer = Buffer.from(await file.arrayBuffer());
  if (buffer.subarray(0, 5).toString('latin1') !== '%PDF-') return { ok: false, code: 'invalid_file', status: 400 };
  return compressPdf(buffer);
}

export async function uploadPdf(req: Request): Promise<UploadResult> {
  const buffer = await readPdf(req);
  if (!Buffer.isBuffer(buffer)) return buffer;

  const path = `${new Date().getFullYear()}/${randomUUID()}.pdf`;
  const bucket = getServerSupabase().storage.from(DOCUMENTS_BUCKET);
  const { error } = await bucket.upload(path, buffer, { contentType: 'application/pdf', cacheControl: '86400', upsert: false });
  if (error) throw error;
  return { ok: true, url: bucket.getPublicUrl(path).data.publicUrl, size: buffer.length, type: 'application/pdf' };
}

/**
 * Interní PDF Modulu 4 do privátního bucketu member-documents (MEMBER_DOCUMENTS_BUCKET). Vrací cestu, ne URL:
 * soubor se stahuje jen přes /api/members/documents/[id]/download s podepsaným odkazem.
 */
export async function uploadPrivatePdf(req: Request, bucketName: string): Promise<PrivateUploadResult> {
  const buffer = await readPdf(req);
  if (!Buffer.isBuffer(buffer)) return buffer;
  const path = `${new Date().getFullYear()}/${randomUUID()}.pdf`;
  const { error } = await getServerSupabase().storage.from(bucketName).upload(path, buffer, { contentType: 'application/pdf', upsert: false });
  if (error) throw error;
  return { ok: true, path, size: buffer.length };
}
