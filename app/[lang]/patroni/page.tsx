import type { Metadata } from 'next';
import MentoringView from './MentoringView';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  return { title: lang === 'en' ? 'Freshman mentors | Pupen' : 'Patroni pro prváky | Pupen' };
}

export default async function PatroniPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  return <MentoringView lang={lang === 'en' ? 'en' : 'cs'} />;
}
