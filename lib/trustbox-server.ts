import { createHash, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { requireModulePermission, type AuthContext } from '@/lib/auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { isMailerConfigured, mailMode, sendMail } from '@/lib/mailer';
import { decryptBuffer, decryptJson, encryptBuffer } from '@/lib/trustbox-crypto';
import { TRUSTBOX_MAX_IMAGES, type TrustboxMessage } from '@/lib/trustbox';
import type { ModuleAccess } from '@/lib/rbac';

/**
 * Schránka důvěry na serveru. Service role jen po guardu: řešitel přes requireTrustboxHandler(),
 * oznamovatel přes ověřený přístupový kód (HMAC v DB). Nic z toho se neloguje s obsahem.
 */

export const TRUSTBOX_BUCKET = 'trustbox-attachments';
const IMAGE_INPUT_MAX = 5 * 1024 * 1024;
const IMAGE_MIME = ['image/jpeg', 'image/png', 'image/webp'];

export type Attachment = { path: string; mime: 'image/jpeg'; size: number };

/** Řešitel = oprávnění k modulu trustbox A ZÁROVEŇ zápis v trustbox_handlers (ADM-005). Superadmin bez zápisu obsah nevidí. */
export async function requireTrustboxHandler(req: Request, level: ModuleAccess): Promise<AuthContext> {
  const ctx = await requireModulePermission(req, 'trustbox', level);
  if (!(await isTrustboxHandler(ctx.user.id))) throw new Error('Forbidden');
  return ctx;
}

export async function isTrustboxHandler(userId: string): Promise<boolean> {
  const { data, error } = await getServerSupabase().from('trustbox_handlers').select('user_id').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return !!data;
}

/** Klíč rate limitu z IP bez uložení IP (jen v paměti procesu, hash se solí z data). */
export function anonymousKey(ip: string | null): string {
  const day = new Date().toISOString().slice(0, 10);
  return createHash('sha256').update(`trustbox:${day}:${ip ?? 'unknown'}`).digest('hex').slice(0, 32);
}

type MessageRow = { id: string; author: 'reporter' | 'staff'; kind: TrustboxMessage['kind']; body_enc: string; attachments: unknown; created_at: string };

export async function loadMessages(reportId: string): Promise<TrustboxMessage[]> {
  const { data, error } = await getServerSupabase()
    .from('trustbox_messages')
    .select('id, author, kind, body_enc, attachments, created_at')
    .eq('report_id', reportId)
    .order('created_at')
    .order('id');
  if (error) throw error;
  return ((data ?? []) as MessageRow[]).map((row) => ({
    id: row.id,
    author: row.author,
    kind: row.kind,
    body: decryptJson<TrustboxMessage['body']>(row.body_enc) ?? { text: '' },
    images: Array.isArray(row.attachments) ? row.attachments.length : 0,
    created_at: row.created_at,
  }));
}

/** Obrázky z multipart formuláře: překódování přes sharp (zahodí EXIF/GPS, COM-046), zašifrování, uložení. */
export async function storeImages(files: File[]): Promise<Attachment[] | { code: 'invalid_image' | 'file_too_large' }> {
  if (files.length > TRUSTBOX_MAX_IMAGES) return { code: 'invalid_image' };
  const out: Attachment[] = [];
  for (const file of files) {
    if (file.size > IMAGE_INPUT_MAX) return { code: 'file_too_large' };
    if (!IMAGE_MIME.includes(file.type)) return { code: 'invalid_image' };
    let jpeg: Buffer;
    try {
      jpeg = await sharp(Buffer.from(await file.arrayBuffer()))
        .rotate()
        .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 82 })
        .toBuffer();
    } catch {
      return { code: 'invalid_image' };
    }
    const path = `${randomUUID()}.bin`;
    const { error } = await getServerSupabase().storage.from(TRUSTBOX_BUCKET).upload(path, encryptBuffer(jpeg), { contentType: 'application/octet-stream', upsert: false });
    if (error) throw error;
    out.push({ path, mime: 'image/jpeg', size: jpeg.length });
  }
  return out;
}

export async function readImage(messageId: string, reportId: string | null, index: number): Promise<Buffer | null> {
  let query = getServerSupabase().from('trustbox_messages').select('attachments, report_id').eq('id', messageId);
  if (reportId) query = query.eq('report_id', reportId);
  const { data, error } = await query.maybeSingle();
  if (error) throw error;
  const list = Array.isArray(data?.attachments) ? (data.attachments as Attachment[]) : [];
  const item = list[index];
  if (!item?.path) return null;
  const { data: blob, error: downloadError } = await getServerSupabase().storage.from(TRUSTBOX_BUCKET).download(item.path);
  if (downloadError || !blob) return null;
  try {
    return decryptBuffer(Buffer.from(await blob.arrayBuffer()));
  } catch {
    return null;
  }
}

/** Smaže podnět včetně šifrovaných příloh. */
export async function purgeReports(ids: string[]): Promise<number> {
  if (!ids.length) return 0;
  const supabase = getServerSupabase();
  const { data: rows, error } = await supabase.from('trustbox_messages').select('attachments').in('report_id', ids);
  if (error) throw error;
  const paths = (rows ?? []).flatMap((r) => (Array.isArray(r.attachments) ? (r.attachments as Attachment[]).map((a) => a.path) : []));
  if (paths.length) {
    const { error: removeError } = await supabase.storage.from(TRUSTBOX_BUCKET).remove(paths);
    if (removeError) console.error('[trustbox] Mazání příloh selhalo:', removeError.message);
  }
  const { data: deleted, error: deleteError } = await supabase.from('trustbox_reports').delete().in('id', ids).select('id');
  if (deleteError) throw deleteError;
  return deleted?.length ?? 0;
}

export function canSendMail(): boolean {
  return isMailerConfigured() || mailMode() === 'direct';
}

/** Upozornění řešitelům bez obsahu podnětu (jen označení a odkaz do adminu). */
export async function notifyHandlers(subject: string, text: string): Promise<number> {
  const supabase = getServerSupabase();
  const { data: handlers, error } = await supabase.from('trustbox_handlers').select('user_id');
  if (error) throw error;
  const ids = (handlers ?? []).map((h) => h.user_id as string);
  if (!ids.length) return 0;
  const { data: profiles, error: profileError } = await supabase.from('profiles').select('email').in('id', ids).eq('is_active', true);
  if (profileError) throw profileError;
  let sent = 0;
  for (const p of profiles ?? []) {
    if (typeof p.email !== 'string' || !p.email) continue;
    try {
      await sendMail({ to: [p.email], subject, text, allowDirect: true });
      sent += 1;
    } catch (mailError) {
      console.error('[trustbox] Upozornění řešiteli selhalo:', mailError instanceof Error ? mailError.message : mailError);
    }
  }
  return sent;
}

export function formImages(form: FormData): File[] {
  return form.getAll('images').filter((f): f is File => f instanceof File && f.size > 0);
}

export function hourNow(): string {
  const d = new Date();
  d.setUTCMinutes(0, 0, 0);
  return d.toISOString();
}
