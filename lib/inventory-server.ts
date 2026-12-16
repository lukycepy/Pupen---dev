import sharp from 'sharp';
import type { AuthContext } from '@/lib/auth';
import { getDictionary } from '@/lib/get-dictionary';
import { fmt } from '@/lib/format';
import { DEFAULT_INV_CONFIG, type InvConfig, type Loan } from '@/lib/inventory';
import { sendMail } from '@/lib/mailer';
import type { MemberModule } from '@/lib/members';
import { getModuleVisibility, loadMemberProfile, moduleVisibleFor, ModuleHidden } from '@/lib/members-server';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { getServerSupabase } from '@/lib/supabase-server';

export const INV_BUCKET = 'inventory-photos';
export const INV_CONFIG_KEY = 'inventory.config';
const MODULE = 'inventory' as MemberModule;

/** Viditelnost modulu pro přihlášeného (CUST-001). */
export async function assertInventory(ctx: AuthContext): Promise<{ isMember: boolean }> {
  if (!moduleVisibleFor(ctx.profile, MODULE, await getModuleVisibility(MODULE))) throw new ModuleHidden();
  return { isMember: (await loadMemberProfile(ctx.user.id)).is_member };
}

export async function loadInvConfig(): Promise<InvConfig> {
  const { data, error } = await getServerSupabase().from('site_settings').select('value').eq('key', INV_CONFIG_KEY).maybeSingle();
  if (error) throw error;
  return { ...DEFAULT_INV_CONFIG, ...((data?.value as Partial<InvConfig> | null) ?? {}) };
}

export async function loadLoans(filter: { userId?: string; id?: string; eventId?: string } = {}): Promise<Loan[]> {
  let query = getServerSupabase()
    .from('inv_loans')
    .select('*, inv_loan_items(item_id, qty, photo_out, photo_in, condition_note, inv_items(name, accessories, requires_training))')
    .order('created_at', { ascending: false })
    .limit(500);
  if (filter.userId) query = query.eq('user_id', filter.userId);
  if (filter.id) query = query.eq('id', filter.id);
  if (filter.eventId) query = query.eq('event_id', filter.eventId);
  const { data, error } = await query;
  if (error) throw error;
  type Line = { item_id: string; qty: number; photo_out: string | null; photo_in: string | null; condition_note: string; inv_items: { name: string; accessories: string[]; requires_training: boolean } | null };
  return (data ?? []).map((row) => {
    const { inv_loan_items, ...loan } = row as Record<string, unknown> & { inv_loan_items: Line[] };
    return {
      ...(loan as unknown as Loan),
      items: (inv_loan_items ?? []).map(({ inv_items, ...line }) => ({ ...line, name: inv_items?.name ?? '—', accessories: inv_items?.accessories ?? [], requires_training: !!inv_items?.requires_training })),
    };
  });
}

export type MailKind = 'requested' | 'approved' | 'rejected' | 'pickup' | 'returnSoon' | 'overdue';

/** E-mail půjčujícímu; chyba odeslání nesmí shodit operaci. */
export async function mailLoan(loan: Loan, kind: MailKind): Promise<boolean> {
  if (!loan.borrower_email) return false;
  try {
    const dict = await getDictionary('cs');
    const t = dict.inventoryPage.mail;
    const when = (iso: string) => new Date(iso).toLocaleString('cs-CZ', { timeZone: 'Europe/Prague' });
    const lines = [
      t[kind],
      '',
      ...loan.items.map((i) => `• ${i.qty}× ${i.name}`),
      '',
      fmt(t.term, { from: when(loan.starts_at), to: when(loan.ends_at) }),
      `${getPublicBaseUrl()}/cs/pujcovna`,
    ];
    await sendMail({ to: [loan.borrower_email], subject: t.subject, text: lines.join('\n') });
    return true;
  } catch (error) {
    console.error('[inventory] e-mail:', error instanceof Error ? error.message : error);
    return false;
  }
}

/** Fotka z mobilu: otočit podle EXIF, zmenšit, překódovat (EXIF zmizí) a uložit do privátního bucketu. */
export async function storeInventoryPhoto(file: File, path: string): Promise<string> {
  const source = sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 50_000_000 });
  if (!['jpeg', 'png', 'webp'].includes((await source.metadata()).format ?? '')) throw new Error('invalid_image');
  const image = await source.rotate().resize(1600, 1600, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 75 }).toBuffer();
  const { error } = await getServerSupabase().storage.from(INV_BUCKET).upload(path, image, { contentType: 'image/webp', upsert: true });
  if (error) throw error;
  return path;
}

export async function signPhoto(path: string): Promise<string | null> {
  const { data } = await getServerSupabase().storage.from(INV_BUCKET).createSignedUrl(path, 120);
  return data?.signedUrl ?? null;
}

export function loanErrorCode(message: string): string | null {
  return ['unavailable', 'overdue_block', 'too_many_loans', 'invalid_status', 'invalid_input'].find((code) => message.includes(code)) ?? null;
}
