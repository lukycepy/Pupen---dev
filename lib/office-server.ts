import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { todayPrague } from '@/lib/calendar';
import { getDictionary } from '@/lib/get-dictionary';
import { fillTemplate, type Issued, type Template } from '@/lib/office';
import { renderPdf } from '@/lib/office-pdf';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { getServerSupabase } from '@/lib/supabase-server';

export const OFFICE_BUCKET = 'office';
export const SIGNER_KEY = 'office.signer';
export type Signer = { name: string; role: string; signature_path: string | null; allowed: string[] };
export const ISSUED_COLUMNS = 'id, number, code, template_key, lang, title, recipient_name, user_id, event_id, stamped, created_at, revoked_at, revoke_reason';

export const shareHash = (token: string) => createHash('sha256').update(token).digest('hex');
export const newVerifyCode = () => randomBytes(8).toString('hex').toUpperCase();
export const verifyUrl = (code: string, lang: string) => `${getPublicBaseUrl()}/${lang}/overeni/${code}`;

export async function loadSigner(): Promise<Signer> {
  const { data, error } = await getServerSupabase().from('site_settings').select('value').eq('key', SIGNER_KEY).maybeSingle();
  if (error) throw error;
  return { name: '', role: '', signature_path: null, allowed: [], ...((data?.value as Partial<Signer> | null) ?? {}) };
}

export async function downloadFile(path: string): Promise<Buffer> {
  const { data, error } = await getServerSupabase().storage.from(OFFICE_BUCKET).download(path);
  if (error) throw error;
  return Buffer.from(await data.arrayBuffer());
}

export async function uploadFile(path: string, bytes: Buffer, contentType: string): Promise<void> {
  const { error } = await getServerSupabase().storage.from(OFFICE_BUCKET).upload(path, bytes, { contentType });
  if (error) throw error;
}

export type IssueInput = {
  template: Template;
  lang: 'cs' | 'en';
  values: Record<string, string>;
  userId?: string | null;
  eventId?: string | null;
  stamp: boolean;
  drawnSignature?: Buffer | null;
  createdBy: string;
};

/** Obsah dokumentu bez uložení; bez čísla slouží jako náhled (DOC-017). */
export async function composePdf(input: Omit<IssueInput, 'createdBy' | 'userId' | 'eventId'>, issued?: { number: string; code: string }): Promise<{ pdf: Buffer; title: string; recipient: string }> {
  const { template, lang } = input;
  const values: Record<string, string> = { datum: new Date().toLocaleDateString(lang === 'en' ? 'en-GB' : 'cs-CZ', { timeZone: 'Europe/Prague' }), ...input.values };
  const title = fillTemplate((lang === 'en' ? template.title_en : '') || template.title_cs, values);
  const body = fillTemplate((lang === 'en' ? template.body_en : '') || template.body_cs, { ...values, cislo: issued?.number ?? '' });
  const t = (await getDictionary(lang)).officePage;
  let stamp = null;
  if (input.stamp) {
    const signer = await loadSigner();
    stamp = { name: signer.name, role: signer.role, signature: signer.signature_path ? await downloadFile(signer.signature_path) : null };
  }
  const pdf = await renderPdf({
    title, body, letterhead: template.letterhead, number: issued?.number, stamp, drawnSignature: input.drawnSignature,
    verifyUrl: issued && template.verifiable ? verifyUrl(issued.code, lang) : undefined, verifyLabel: t.verifyLabel,
  });
  return { pdf, title, recipient: values.jmeno ?? values.partner ?? values.darce ?? '' };
}

/** Vystaví dokument: číslo, PDF, archiv (DOC-011, DOC-018). */
export async function issueDocument(input: IssueInput): Promise<{ issued: Issued; pdf: Buffer }> {
  const db = getServerSupabase();
  const { data: number, error: numberError } = await db.rpc('doc_next_number', { p_year: Number(todayPrague().slice(0, 4)) });
  if (numberError) throw numberError;
  const code = newVerifyCode();
  const { pdf, title, recipient } = await composePdf(input, { number: number as string, code });
  const path = `issued/${randomUUID()}.pdf`;
  await uploadFile(path, pdf, 'application/pdf');
  const { data, error } = await db
    .from('doc_issued')
    .insert({ number, code, template_key: input.template.key, lang: input.lang, title, recipient_name: recipient, user_id: input.userId ?? null, event_id: input.eventId ?? null, path, stamped: input.stamp, created_by: input.createdBy })
    .select(ISSUED_COLUMNS)
    .single();
  if (error) throw error;
  return { issued: data as unknown as Issued, pdf };
}

export async function logAccess(row: { file_id?: string; issued_id?: string; user_id?: string | null; via: 'admin' | 'member' | 'share' | 'public' }): Promise<void> {
  const { error } = await getServerSupabase().from('doc_access_log').insert(row);
  if (error) console.error('[office] audit stažení:', error.message);
}

export function pdfResponse(bytes: Buffer, filename: string, type = 'application/pdf', inline = false): Response {
  return new Response(new Uint8Array(bytes), {
    headers: {
      'Content-Type': type,
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(filename)}`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
