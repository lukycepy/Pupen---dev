import { PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream } from '@cantoo/pdf-lib';
import sharp from 'sharp';

/** Od této velikosti se nahrané PDF zkouší zmenšit (DOC-032). */
export const PDF_COMPRESS_MIN_BYTES = 1024 * 1024;
const IMAGE_MAX_DIMENSION = 2000;

/** Překóduje velké JPEG obrázky uvnitř PDF. Jen prosté RGB/šedé bez masek a filtrů navíc, ostatní nechá být. */
async function shrinkImages(doc: PDFDocument): Promise<void> {
  for (const [ref, object] of doc.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFRawStream)) continue;
    const dict: PDFDict = object.dict;
    const is = (key: string, value: string) => String(dict.get(PDFName.of(key))) === value;
    if (!is('Subtype', '/Image') || !is('Filter', '/DCTDecode')) continue;
    if (!is('ColorSpace', '/DeviceRGB') && !is('ColorSpace', '/DeviceGray')) continue;
    if (['SMask', 'Mask', 'Decode', 'DecodeParms'].some((k) => dict.has(PDFName.of(k)))) continue;
    try {
      let pipeline = sharp(Buffer.from(object.contents)).resize({ width: IMAGE_MAX_DIMENSION, height: IMAGE_MAX_DIMENSION, fit: 'inside', withoutEnlargement: true });
      if (is('ColorSpace', '/DeviceGray')) pipeline = pipeline.toColourspace('b-w');
      const { data, info } = await pipeline.jpeg({ quality: 70 }).toBuffer({ resolveWithObject: true });
      if (data.length >= object.contents.length) continue;
      const next = dict.clone(doc.context);
      next.set(PDFName.of('Width'), PDFNumber.of(info.width));
      next.set(PDFName.of('Height'), PDFNumber.of(info.height));
      next.set(PDFName.of('Length'), PDFNumber.of(data.length));
      doc.context.assign(ref, PDFRawStream.of(next, new Uint8Array(data)));
    } catch {
      // Obrázek, který sharp neumí přečíst, zůstane beze změny.
    }
  }
}

/**
 * Zmenší velké PDF. Podepsané (přepis by podpis zneplatnil), šifrované nebo poškozené PDF vrací beze změny,
 * stejně tak když výsledek není menší.
 */
export async function compressPdf(input: Buffer): Promise<Buffer> {
  if (input.length < PDF_COMPRESS_MIN_BYTES || input.includes('/ByteRange')) return input;
  try {
    const doc = await PDFDocument.load(input, { updateMetadata: false });
    await shrinkImages(doc);
    const output = Buffer.from(await doc.save({ useObjectStreams: true }));
    return output.length < input.length ? output : input;
  } catch {
    return input;
  }
}

/** Zaheslování exportovaného PDF (DOC-038). Heslo se nikam neukládá. */
export async function protectPdf(input: Buffer, password: string): Promise<Buffer> {
  const doc = await PDFDocument.load(input, { updateMetadata: false });
  doc.encrypt({ userPassword: password, ownerPassword: crypto.randomUUID(), permissions: { printing: 'highResolution' } });
  return Buffer.from(await doc.save());
}
