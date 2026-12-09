import { redirect } from 'next/navigation';
import { normalizePublicMode } from '@/lib/site/public-mode';
import { getDictionary } from '@/lib/get-dictionary';
import { getPublicSiteConfigRow, type PublicSiteConfigRow } from '@/lib/site/public-config-server';
import { sanitizeHomeConfig } from '@/lib/site/home-sanitize';
import HomePageClient from './HomePageClient';

// Konfigurace webu se čte při SSR; stránku přegenerujeme nejpozději po 30 s (ISR).
export const revalidate = 30;

const isSafeImageSrc = (value: unknown): value is string =>
  typeof value === 'string' && !!value && (value.startsWith('/') || /^https?:\/\//.test(value));

function getMaintenanceWindow(row: PublicSiteConfigRow) {
  const now = Date.now();
  const startAt = row?.maintenance_start_at ? Date.parse(String(row.maintenance_start_at)) : null;
  const endAt = row?.maintenance_end_at ? Date.parse(String(row.maintenance_end_at)) : null;
  return {
    ended: !!endAt && now >= endAt,
    windowAllows: (!startAt || now >= startAt) && (!endAt || now < endAt),
  };
}

function pickLegacyHeroBg(legacy: unknown): string {
  if (Array.isArray(legacy) && legacy.length > 0) {
    const pick = legacy[Math.floor(Math.random() * legacy.length)];
    return isSafeImageSrc(pick) ? pick : '';
  }
  return isSafeImageSrc(legacy) ? legacy : '';
}

export default async function PupenWeb({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  const locale = lang === 'en' ? 'en' : 'cs';

  const row = await getPublicSiteConfigRow();
  const { ended, windowAllows } = getMaintenanceWindow(row);
  const home = row?.home && typeof row.home === 'object' ? row.home : {};
  const publicMode = normalizePublicMode((home as { public_mode?: unknown }).public_mode, !!row?.maintenance_enabled);

  // redirect() vyhazuje výjimku, proto nesmí být uvnitř try/catch.
  if (publicMode !== 'default' && !ended && windowAllows) {
    redirect(publicMode === 'maintenance' ? `/${locale}/odstavka` : `/${locale}/info`);
  }

  let dict: any = null;
  try {
    dict = (await getDictionary(locale)).homePage;
  } catch {}

  // Pozadí hero vybereme už na serveru (A/B variantu řeší klient, protože závisí na localStorage).
  const initialHeroBg = pickLegacyHeroBg((home as any)?.hero?.backgrounds);

  return <HomePageClient lang={locale} initialDict={dict} initialHome={sanitizeHomeConfig(home)} initialHeroBg={initialHeroBg} />;
}
