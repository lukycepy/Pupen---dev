import crypto from 'crypto';

export type AbVariant = 'a' | 'b';
export type AbMode = 'split' | 'sample';

/** Deterministické pořadí příjemce v kampani (stejný vstup = stejný výsledek). */
function bucket(campaignId: string, email: string) {
  return crypto.createHash('sha256').update(`${campaignId}|${email}`).digest().readUInt32BE(0);
}

/** Režim „split“: celé publikum rozdělené v poměru abSplit % (A) / zbytek (B). */
export function assignSplitVariant(campaignId: string, email: string, abSplit: number): AbVariant {
  return bucket(campaignId, email) % 100 < abSplit ? 'a' : 'b';
}

export function clampSamplePct(v: unknown) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(45, Math.max(5, Math.round(n))) : 20;
}

/**
 * Režim „sample“: samplePct % příjemců dostane A, stejně velký vzorek B a zbytek (holdout)
 * čeká na vyhodnocení – pak dostane vítězný předmět.
 */
export function splitSample(campaignId: string, recipients: string[], samplePct: number) {
  const sorted = [...recipients].sort((x, y) => bucket(campaignId, x) - bucket(campaignId, y));
  const k = Math.max(1, Math.floor((sorted.length * clampSamplePct(samplePct)) / 100));
  if (sorted.length < 4) return { a: sorted.slice(0, Math.ceil(sorted.length / 2)), b: sorted.slice(Math.ceil(sorted.length / 2)), holdout: [] as string[] };
  return { a: sorted.slice(0, k), b: sorted.slice(k, 2 * k), holdout: sorted.slice(2 * k) };
}

export type AbCampaign = { target_count: number | null; ab_enabled: boolean | null; ab_mode?: string | null; ab_split?: number | null; ab_holdout_count?: number | null };
export type AbEvent = { event_type?: string | null; email?: string | null; variant?: string | null };
export type AbVariantStats = { sent: number; uniqueOpens: number; uniqueClicks: number; openRate: number; clickRate: number };

/** Odhad počtu odeslaných e-mailů na variantu (split je hash-based, proto jen přibližně). */
export function variantAudience(c: AbCampaign): Record<AbVariant, number> {
  const total = Number(c.target_count || 0);
  if (c.ab_mode === 'sample') {
    const sample = Math.max(0, total - Number(c.ab_holdout_count || 0));
    return { a: Math.ceil(sample / 2), b: Math.floor(sample / 2) };
  }
  const a = Math.round((total * Number(c.ab_split ?? 50)) / 100);
  return { a, b: total - a };
}

export function computeAbStats(c: AbCampaign, events: AbEvent[]) {
  const sets = { a: { open: new Set<string>(), click: new Set<string>() }, b: { open: new Set<string>(), click: new Set<string>() } };
  for (const e of events) {
    const v = String(e.variant || '').toLowerCase();
    if (v !== 'a' && v !== 'b') continue;
    const email = String(e.email || '').trim().toLowerCase();
    if (!email) continue;
    if (e.event_type === 'open') sets[v].open.add(email);
    else if (e.event_type === 'click') {
      sets[v].click.add(email);
      sets[v].open.add(email); // klik bez načteného pixelu = také otevření
    }
  }
  const aud = variantAudience(c);
  const mk = (v: AbVariant): AbVariantStats => {
    const sent = aud[v];
    const uo = sets[v].open.size;
    const uc = sets[v].click.size;
    return { sent, uniqueOpens: uo, uniqueClicks: uc, openRate: sent ? uo / sent : 0, clickRate: sent ? uc / sent : 0 };
  };
  const a = mk('a');
  const b = mk('b');
  return { a, b, suggestedWinner: pickWinner(a, b), confidence: twoProportionConfidence(a, b) };
}

/** Vítěz podle open rate; při shodě rozhoduje click rate, jinak A. */
export function pickWinner(a: AbVariantStats, b: AbVariantStats): AbVariant {
  if (b.openRate > a.openRate) return 'b';
  if (b.openRate === a.openRate && b.clickRate > a.clickRate) return 'b';
  return 'a';
}

/** Přibližná jistota rozdílu open rate (dvouvýběrový z-test, 0–1). */
export function twoProportionConfidence(a: AbVariantStats, b: AbVariantStats) {
  if (!a.sent || !b.sent) return 0;
  const p = (a.uniqueOpens + b.uniqueOpens) / (a.sent + b.sent);
  const se = Math.sqrt(p * (1 - p) * (1 / a.sent + 1 / b.sent));
  if (!se) return 0;
  const z = Math.abs(a.openRate - b.openRate) / se;
  // Aproximace normální CDF (Abramowitz–Stegun)
  const t = 1 / (1 + 0.2316419 * z);
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const tail = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return Math.max(0, Math.min(1, 1 - 2 * tail));
}
