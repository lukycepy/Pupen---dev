import QRCode from 'qrcode';
import { buildSpdString, type SpdPaymentInput } from '@/lib/payments/spd';
import { getPaymentSettings } from '@/lib/payments/settings';

export type PaymentQrRequest = Omit<SpdPaymentInput, 'account' | 'bic' | 'recipientName'> & {
  /** Přepíše účet z nastavení (jen interní použití – např. testy). */
  account?: string;
};

/** SPD řetězec pro účet spolku z `payment_settings`. */
export async function buildAssociationSpd(input: PaymentQrRequest) {
  const settings = await getPaymentSettings();
  const account = input.account || settings.iban || '';
  if (!account) return { ok: false as const, error: 'NOT_CONFIGURED' as const };
  const res = buildSpdString({ ...input, account, bic: settings.bic, recipientName: settings.recipientName });
  return res.ok ? { ...res, settings } : res;
}

const QR_OPTS = { errorCorrectionLevel: 'M' as const, margin: 2 };

export async function renderQrSvg(data: string, size = 240) {
  return QRCode.toString(data, { ...QR_OPTS, type: 'svg', width: size, color: { dark: '#000000', light: '#ffffff' } });
}

export async function renderQrPng(data: string, size = 240) {
  return QRCode.toBuffer(data, { ...QR_OPTS, type: 'png', width: size });
}

export async function renderQrPngDataUrl(data: string, size = 240) {
  return QRCode.toDataURL(data, { ...QR_OPTS, width: size });
}
