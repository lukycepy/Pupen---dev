import { createHash } from 'node:crypto';
import { sendMail } from '@/lib/mailer';
import { getServerSupabase } from '@/lib/supabase-server';

/** Vlastní evidence serverových chyb (DEV-016). Bez těla požadavku; tokeny a e-maily se ze zprávy vymažou. */
export async function recordError(message: string, path: string): Promise<void> {
  try {
    const clean = message.replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[e-mail]').replace(/[A-Za-z0-9_-]{24,}/g, '[…]').slice(0, 500);
    const route = path.split('?')[0].replace(/[A-Za-z0-9_-]{24,}/g, '[…]').slice(0, 200);
    const signature = createHash('sha256').update(`${clean}|${route}`).digest('hex').slice(0, 32);
    const db = getServerSupabase();
    const { data, error } = await db.rpc('record_app_error', { p_signature: signature, p_message: clean, p_path: route });
    if (error || !data) return;
    const admins = await db.from('profiles').select('email').eq('role', 'superadmin').eq('is_active', true).not('email', 'is', null).limit(5);
    for (const a of admins.data ?? []) await sendMail({ to: [a.email as string], subject: 'Pupen: chyba na serveru', text: `${route}\n\n${clean}` });
  } catch {
    // Evidence chyb nesmí vyvolat další chybu.
  }
}
