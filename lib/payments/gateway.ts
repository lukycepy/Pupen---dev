/**
 * Příprava rozhraní pro online platby kartou. Žádná brána není napojena: dokud v `.env` není
 * kompletní konfigurace (`PAYMENT_GATEWAY_PROVIDER` + `PAYMENT_GATEWAY_API_KEY` + `PAYMENT_GATEWAY_MERCHANT_ID`),
 * `getPaymentGateway()` vrací null a UI možnost platby kartou vůbec nezobrazuje.
 */
export type PaymentIntentInput = {
  orderId: string;
  amountCzk: number;
  description: string;
  customerEmail?: string | null;
  returnUrl: string;
};

export type PaymentIntentResult = { redirectUrl: string; providerPaymentId: string };

export interface PaymentGatewayProvider {
  readonly id: string;
  createPayment(input: PaymentIntentInput): Promise<PaymentIntentResult>;
  /** Ověření notifikace od brány (podpis); vrací ID platby a stav, nebo null při neplatném požadavku. */
  verifyNotification(req: Request): Promise<{ providerPaymentId: string; status: 'paid' | 'cancelled' | 'pending' } | null>;
}

export type PaymentGatewayConfig = { provider: string; apiKey: string; merchantId: string };

export function getPaymentGatewayConfig(): PaymentGatewayConfig | null {
  const provider = String(process.env.PAYMENT_GATEWAY_PROVIDER || '').trim().toLowerCase();
  const apiKey = String(process.env.PAYMENT_GATEWAY_API_KEY || '').trim();
  const merchantId = String(process.env.PAYMENT_GATEWAY_MERCHANT_ID || '').trim();
  if (!provider || provider === 'none' || !apiKey || !merchantId) return null;
  return { provider, apiKey, merchantId };
}

/** Registr implementací – zatím prázdný (konkrétní brána se doplní až po rozhodnutí). */
const PROVIDERS: Record<string, (cfg: PaymentGatewayConfig) => PaymentGatewayProvider> = {};

export function getPaymentGateway(): PaymentGatewayProvider | null {
  const cfg = getPaymentGatewayConfig();
  if (!cfg) return null;
  const factory = PROVIDERS[cfg.provider];
  return factory ? factory(cfg) : null;
}

/** Jediný zdroj pravdy pro UI: karta se nabízí jen s nakonfigurovanou a implementovanou bránou. */
export function isCardPaymentAvailable() {
  return getPaymentGateway() !== null;
}
