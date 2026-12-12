import { getServerSupabase } from '@/lib/supabase-server';
import { getSecuritySettings } from '@/lib/security/site-settings';

export const PDF_BRANDING_BUCKET = 'pdf_branding';
export type PdfBrandingKind = 'stamp' | 'signature';
export const PDF_BRANDING_MAX_BYTES = 2 * 1024 * 1024;

async function download(path: string | null) {
  if (!path) return null;
  const res = await getServerSupabase().storage.from(PDF_BRANDING_BUCKET).download(path);
  if (res.error || !res.data) return null;
  return new Uint8Array(await res.data.arrayBuffer());
}

/** PNG razítka a podpisu z privátního úložiště, pokud je zapnuto „Přiložit razítko a podpis“. */
export async function loadPdfStampImages(opts: { force?: boolean } = {}) {
  const s = await getSecuritySettings();
  if (!s.pdf_attach_stamp && !opts.force) return { stamp: null, signature: null };
  const [stamp, signature] = await Promise.all([download(s.pdf_stamp_path), download(s.pdf_signature_path)]);
  return { stamp, signature };
}

/**
 * Normalizace nahraného obrázku na PNG s průhledností (max. 1000 px). SVG se rasterizuje;
 * SVG se skripty nebo externími odkazy se odmítne.
 */
export async function normalizeBrandingImage(bytes: Uint8Array, mime: string) {
  const isSvg = mime === 'image/svg+xml' || /^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(Buffer.from(bytes.slice(0, 200)).toString('utf8'));
  if (isSvg) {
    const text = Buffer.from(bytes).toString('utf8');
    if (/<script|on\w+\s*=|<foreignObject|(href|src)\s*=\s*["'](?!#|data:image\/)/i.test(text)) throw new Error('SVG_UNSAFE');
  } else if (mime !== 'image/png') {
    throw new Error('UNSUPPORTED_TYPE');
  }
  const sharp = (await import('sharp')).default;
  const png = await sharp(Buffer.from(bytes), { density: isSvg ? 300 : undefined })
    .resize({ width: 1000, height: 1000, fit: 'inside', withoutEnlargement: !isSvg })
    .png()
    .toBuffer();
  return new Uint8Array(png);
}
