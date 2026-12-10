import { getServerSupabase } from '@/lib/supabase-server';
import { formatIban, ibanToCzechAccount, resolveIban } from '@/lib/payments/spd';

export type PaymentSettings = {
  /** Zobrazované číslo účtu (tak, jak je zadané v adminu). */
  bankAccount: string;
  iban: string | null;
  ibanFormatted: string | null;
  /** Česká podoba účtu odvozená z IBANu (pokud jde o CZ IBAN). */
  czechAccount: string | null;
  bic: string | null;
  recipientName: string;
  donationPresets: number[];
  donationVs: string | null;
  donationMessage: string;
  membershipFeeAmount: number;
  membershipFeeMonths: number;
  bankImap: {
    enabled: boolean;
    folder: string;
    senders: string[];
    lookbackDays: number;
    markSeen: boolean;
  };
};

type Row = Record<string, unknown>;

const DEFAULT_RECIPIENT = 'Studentský spolek Pupen, z.s.';
const DEFAULT_PRESETS = [100, 200, 500, 1000];

function toPresets(value: unknown) {
  const arr = Array.isArray(value) ? value : [];
  const out = arr
    .map((v) => Math.round(Number(v) * 100) / 100)
    .filter((v) => Number.isFinite(v) && v > 0 && v <= 1_000_000);
  return out.length ? Array.from(new Set(out)).slice(0, 8) : DEFAULT_PRESETS;
}

export function mapPaymentSettings(row: Row | null | undefined): PaymentSettings {
  const r = row || {};
  const bankAccount = String(r.bank_account || process.env.BANK_ACCOUNT || '').trim();
  const iban = resolveIban(String(r.iban || '')) || resolveIban(bankAccount);
  const senders = Array.isArray(r.bank_imap_senders) ? (r.bank_imap_senders as unknown[]).map((s) => String(s).trim().toLowerCase()).filter(Boolean) : [];
  return {
    bankAccount: bankAccount || (iban ? ibanToCzechAccount(iban) || formatIban(iban) : ''),
    iban,
    ibanFormatted: iban ? formatIban(iban) : null,
    czechAccount: iban ? ibanToCzechAccount(iban) : null,
    bic: r.bic ? String(r.bic).trim().toUpperCase() : null,
    recipientName: String(r.recipient_name || DEFAULT_RECIPIENT).trim() || DEFAULT_RECIPIENT,
    donationPresets: toPresets(r.donation_presets),
    donationVs: r.donation_vs ? String(r.donation_vs).replace(/\D/g, '').slice(0, 10) || null : null,
    donationMessage: String(r.donation_message || 'Dar spolku Pupen').trim(),
    membershipFeeAmount: Math.max(0, Number(r.membership_fee_amount || 0) || 0),
    membershipFeeMonths: Math.min(60, Math.max(1, Number(r.membership_fee_months || 12) || 12)),
    bankImap: {
      enabled: r.bank_imap_enabled === true,
      folder: String(r.bank_imap_folder || 'INBOX').trim() || 'INBOX',
      senders,
      lookbackDays: Math.min(90, Math.max(1, Number(r.bank_imap_lookback_days || 14) || 14)),
      markSeen: r.bank_imap_mark_seen === true,
    },
  };
}

let cache: { at: number; value: PaymentSettings } | null = null;
const TTL_MS = 30_000;

/** Platební nastavení (service role, krátká cache). Nikdy nevrací API tokeny. */
export async function getPaymentSettings(opts: { fresh?: boolean } = {}): Promise<PaymentSettings> {
  if (!opts.fresh && cache && Date.now() - cache.at < TTL_MS) return cache.value;
  let row: Row | null = null;
  try {
    const supabase = getServerSupabase();
    const res = await supabase.from('payment_settings').select('*').order('id', { ascending: true }).limit(1).maybeSingle();
    if (!res.error) row = (res.data as Row) || null;
  } catch {}
  const value = mapPaymentSettings(row);
  cache = { at: Date.now(), value };
  return value;
}

export function invalidatePaymentSettingsCache() {
  cache = null;
}
