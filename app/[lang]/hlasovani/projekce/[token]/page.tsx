import type { Metadata } from 'next';
import QRCode from 'qrcode';
import { notFound } from 'next/navigation';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { getSessionUser } from '@/lib/auth';
import { lookupProjection } from '@/lib/voting-projection';
import { buildProjectionPayload } from '@/lib/voting-server';
import type { ProjectionPayload } from '@/lib/voting';
import ProjectionScreen from './ProjectionScreen';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ lang: string; token: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  const dict = await getDictionary(lang);
  return { title: dict.projection.metaTitle, robots: { index: false, follow: false }, referrer: 'no-referrer' };
}

/**
 * 16:9 live projekce hlasování (VOT-012) pro sdílení karty v Google Meet / Microsoft Teams nebo projektor.
 * Bez přihlášení: token ověřuje server service rolí a platí u každé viditelnosti modulu kromě `hidden`.
 * Neplatný/prošlý odkaz → 404. Skrytý modul voting → srozumitelná obrazovka (správce s právem `voting` vidí náhled).
 */
export default async function ProjectionPage({ params }: Props) {
  const { lang: rawLang, token } = await params;
  const lang = normalizeLocale(rawLang);
  // VOT-035: QR vede do hlasovací kabiny (ta vyžaduje přihlášení člena, token projekce neobsahuje).
  const joinQr = await QRCode.toDataURL(`${getPublicBaseUrl()}/${lang}/clen/hlasovani`, { width: 400, margin: 1, color: { dark: '#000000', light: '#ffffff' } }).catch(() => '');
  let initial: ProjectionPayload | null = null;
  let hidden = false;
  try {
    let lookup = await lookupProjection(token);
    if (lookup.state === 'hidden') {
      const viewer = await getSessionUser().catch(() => null);
      if (viewer) lookup = await lookupProjection(token, viewer);
    }
    if (lookup.state === 'ok') initial = await buildProjectionPayload(lookup.session);
    else hidden = lookup.state === 'hidden';
  } catch (error) {
    // Build ani render nesmí padat na nedostupné DB (pravidlo 8).
    console.error('[hlasovani/projekce]', error instanceof Error ? error.message : error);
  }
  if (!initial && !hidden) notFound();
  return <ProjectionScreen token={token} initial={initial} joinQr={joinQr} />;
}
