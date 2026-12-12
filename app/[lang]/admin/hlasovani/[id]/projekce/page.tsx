import ProjectionClient from './ProjectionClient';

export const dynamic = 'force-dynamic';

export default async function VotingProjectionPage({ params }: { params: Promise<{ lang: string; id: string }> }) {
  const { lang, id } = await params;
  return <ProjectionClient lang={lang === 'en' ? 'en' : 'cs'} id={id} />;
}
