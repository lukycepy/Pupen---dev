import { notFound } from 'next/navigation';
import { getPublishedEvent } from '@/lib/events/live';
import QuestionsProjector from './QuestionsProjector';

export const dynamic = 'force-dynamic';

/** Projekční režim: připnutý nebo nejhlasovanější dotaz přes celé plátno + QR pro publikum. */
export default async function Page({ params }: { params: Promise<{ lang: string; id: string }> }) {
  const { lang, id } = await params;
  const ev = await getPublishedEvent(id);
  if (!ev) return notFound();
  const l = lang === 'en' ? 'en' : 'cs';
  return <QuestionsProjector eventId={id} lang={l} title={l === 'en' && ev.title_en ? ev.title_en : ev.title} />;
}
