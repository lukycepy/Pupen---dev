import { notFound } from 'next/navigation';
import { getPublishedEvent } from '@/lib/events/live';
import { WallProjector } from '../live-clients';

export const dynamic = 'force-dynamic';

/** Projekční režim fotostěny (fullscreen slideshow + QR). */
export default async function LivePage({ params }: { params: Promise<{ lang: string; id: string }> }) {
  const { lang, id } = await params;
  if (!(await getPublishedEvent(id))) return notFound();
  return <WallProjector eventId={id} lang={lang === 'en' ? 'en' : 'cs'} />;
}
