import { test, expect } from '@playwright/test';
import { PDFDocument } from '@cantoo/pdf-lib';
import sharp from 'sharp';
import { randomBytes } from 'node:crypto';
import { compressPdf, protectPdf } from '../../lib/pdf-tools';

async function scan(): Promise<Buffer> {
  const jpeg = await sharp(randomBytes(2600 * 2600 * 3), { raw: { width: 2600, height: 2600, channels: 3 } }).jpeg({ quality: 100 }).toBuffer();
  const doc = await PDFDocument.create();
  doc.addPage([600, 600]).drawImage(await doc.embedJpg(jpeg), { x: 0, y: 0, width: 600, height: 600 });
  return Buffer.from(await doc.save());
}

test('DOC-032: velké PDF se zmenší a zůstane čitelné', async () => {
  const input = await scan();
  const output = await compressPdf(input);
  expect(output.length).toBeLessThan(input.length / 2);
  expect((await PDFDocument.load(output)).getPageCount()).toBe(1);
});

test('DOC-032: malé a podepsané PDF zůstane beze změny', async () => {
  const small = Buffer.from('%PDF-1.7 malé');
  expect(await compressPdf(small)).toBe(small);
  const signed = Buffer.concat([await scan(), Buffer.from('/ByteRange')]);
  expect(await compressPdf(signed)).toBe(signed);
});

test('DOC-038: zaheslované PDF bez hesla neotevřeš', async () => {
  const doc = await PDFDocument.create();
  doc.addPage();
  const locked = await protectPdf(Buffer.from(await doc.save()), 'tajne-heslo');
  await expect(PDFDocument.load(locked)).rejects.toThrow();
  expect((await PDFDocument.load(locked, { password: 'tajne-heslo' })).getPageCount()).toBe(1);
});
