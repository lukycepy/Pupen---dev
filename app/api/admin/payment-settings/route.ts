import { NextResponse } from 'next/server';
import { requireSuperadmin } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { badRequest, routeError } from '@/lib/http/route-error';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { writeAdminAudit } from '@/lib/admin-audit';
import { resolveIban } from '@/lib/payments/spd';
import { invalidatePaymentSettingsCache } from '@/lib/payments/settings';
import { withSchemaCacheRetry } from '@/lib/schema-cache-retry';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DEFAULTS = {
  bank_account: '',
  integration_type: 'mail',
  notification_email: '',
  iban: '',
  bic: '',
  recipient_name: 'Studentský spolek Pupen, z.s.',
  donation_presets: [100, 200, 500, 1000],
  donation_vs: '',
  donation_message: 'Dar spolku Pupen',
  membership_fee_amount: 0,
  membership_fee_months: 12,
  bank_imap_enabled: false,
  bank_imap_folder: 'INBOX',
  bank_imap_senders: ['automat@fio.cz'],
  bank_imap_lookback_days: 14,
  bank_imap_mark_seen: false,
};

type Row = Record<string, unknown>;

/** Bezpečný tvar pro klienta: chybějící řádek/sloupce → výchozí hodnoty, token Fio se nikdy nevrací. */
function toClient(row: Row | null) {
  const r = row || {};
  const out: Record<string, unknown> = { ...DEFAULTS };
  for (const k of Object.keys(DEFAULTS)) {
    if (r[k] !== null && r[k] !== undefined) out[k] = r[k];
  }
  out.membership_fee_amount = Number(out.membership_fee_amount) || 0;
  if (!Array.isArray(out.donation_presets)) out.donation_presets = DEFAULTS.donation_presets;
  if (!Array.isArray(out.bank_imap_senders)) out.bank_imap_senders = DEFAULTS.bank_imap_senders;
  if (!['mail', 'vs', 'fio'].includes(String(out.integration_type))) out.integration_type = 'mail';
  return { ...out, has_fio_token: typeof r.fio_api_token === 'string' && r.fio_api_token.trim().length > 0 };
}

async function loadRow(): Promise<Row | null> {
  const sb = getServerSupabase();
  const res = await withSchemaCacheRetry(sb, () =>
    sb.from('payment_settings').select('*').order('id', { ascending: true }).limit(1).maybeSingle(),
  );
  if (res.error) throw res.error;
  return (res.data as Row) || null;
}

export async function GET(req: Request) {
  try {
    await requireSuperadmin(req);
    return NextResponse.json({ ok: true, settings: toClient(await loadRow()) });
  } catch (e) {
    return routeError(e);
  }
}

const str = (v: unknown, max = 200) => String(v ?? '').trim().slice(0, max);
const int = (v: unknown, min: number, max: number, def: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};

export async function PUT(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireSuperadmin(req);
    const b = (await req.json().catch(() => null)) as Row | null;
    if (!b || typeof b !== 'object') return badRequest('INVALID_INPUT');

    const ibanInput = str(b.iban, 50);
    const iban = ibanInput ? resolveIban(ibanInput) : null;
    if (ibanInput && !iban) return badRequest('INVALID_IBAN');
    const bankAccount = str(b.bank_account, 50);
    if (!ibanInput && bankAccount && !resolveIban(bankAccount)) return badRequest('INVALID_ACCOUNT');
    const donationVs = str(b.donation_vs, 20).replace(/\D/g, '');
    if (donationVs.length > 10) return badRequest('INVALID_VS');
    const integration = ['mail', 'vs', 'fio'].includes(String(b.integration_type)) ? String(b.integration_type) : 'mail';
    const email = str(b.notification_email, 200);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return badRequest('INVALID_EMAIL');

    const presets = (Array.isArray(b.donation_presets) ? b.donation_presets : [])
      .map((v) => Number(v))
      .filter((v) => Number.isFinite(v) && v > 0 && v <= 1_000_000)
      .slice(0, 8);
    const senders = (Array.isArray(b.bank_imap_senders) ? b.bank_imap_senders : [])
      .map((v) => str(v, 200).toLowerCase())
      .filter(Boolean)
      .slice(0, 20);

    const patch: Row = {
      id: 1,
      bank_account: bankAccount || null,
      integration_type: integration,
      notification_email: email || null,
      iban,
      bic: str(b.bic, 11).replace(/\s+/g, '').toUpperCase() || null,
      recipient_name: str(b.recipient_name, 35) || DEFAULTS.recipient_name,
      donation_presets: presets.length ? presets : DEFAULTS.donation_presets,
      donation_vs: donationVs || null,
      donation_message: str(b.donation_message, 40) || DEFAULTS.donation_message,
      membership_fee_amount: Math.max(0, Number(b.membership_fee_amount) || 0),
      membership_fee_months: int(b.membership_fee_months, 1, 60, 12),
      bank_imap_enabled: b.bank_imap_enabled === true,
      bank_imap_folder: str(b.bank_imap_folder, 100) || 'INBOX',
      bank_imap_senders: senders,
      bank_imap_lookback_days: int(b.bank_imap_lookback_days, 1, 90, 14),
      bank_imap_mark_seen: b.bank_imap_mark_seen === true,
      updated_at: new Date().toISOString(),
    };
    // Token Fio: prázdné pole = beze změny, explicitní `clear_fio_token` = smazat.
    const newToken = str(b.fio_api_token, 200);
    if (newToken) patch.fio_api_token = newToken;
    else if (b.clear_fio_token === true) patch.fio_api_token = null;

    const sb = getServerSupabase();
    const res = await withSchemaCacheRetry(sb, () => sb.from('payment_settings').upsert(patch, { onConflict: 'id' }));
    if (res.error) throw res.error;
    invalidatePaymentSettingsCache();

    await writeAdminAudit({
      adminEmail: user.email,
      action: 'PAYMENT_SETTINGS_UPDATE',
      targetId: 'payment_settings',
      details: { entity_type: 'payment_settings', integration_type: integration, fio_token_changed: !!newToken || b.clear_fio_token === true },
    });
    return NextResponse.json({ ok: true, settings: toClient(await loadRow()) });
  } catch (e) {
    return routeError(e);
  }
}
