import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { loadProjectionSession } from '@/lib/voting-projection';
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
 * Bez přihlášení: token ověřuje server service rolí. Neplatný/prošlý odkaz nebo skrytý modul voting → 404.
 */
export default async function ProjectionPage({ params }: Props) {
  const { lang: rawLang, token } = await params;
  normalizeLocale(rawLang);
  let initial: ProjectionPayload | null = null;
  try {
    const session = await loadProjectionSession(token);
    if (session) initial = await buildProjectionPayload(session);
  } catch (error) {
    // Build ani render nesmí padat na nedostupné DB (pravidlo 8).
    console.error('[hlasovani/projekce]', error instanceof Error ? error.message : error);
  }
  if (!initial) notFound();
  return <ProjectionScreen token={token} initial={initial} />;
}
