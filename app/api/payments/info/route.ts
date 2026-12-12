import { getPaymentSettings } from '@/lib/payments/settings';
import { isCardPaymentAvailable } from '@/lib/payments/gateway';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Veřejné platební údaje spolku (účet, příjemce, předvolby darů) – bez jakýchkoli tajemství. */
export async function GET() {
  const s = await getPaymentSettings();
  return Response.json(
    {
      ok: true,
      configured: !!s.iban,
      cardPaymentAvailable: isCardPaymentAvailable(),
      bankAccount: s.czechAccount || s.bankAccount || null,
      iban: s.ibanFormatted,
      recipientName: s.recipientName,
      donationPresets: s.donationPresets,
      donationVs: s.donationVs,
      donationMessage: s.donationMessage,
      membershipFeeAmount: s.membershipFeeAmount,
      membershipFeeMonths: s.membershipFeeMonths,
    },
    { headers: { 'cache-control': 'public, max-age=60' } },
  );
}
