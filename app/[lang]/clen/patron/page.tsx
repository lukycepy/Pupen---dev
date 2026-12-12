import MentoringView from '../../patroni/MentoringView';

export const dynamic = 'force-dynamic';

/** Členská vstupní stránka programu patronů – starší studenti se tu hlásí jako patroni. */
export default async function MemberPatronPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  return <MentoringView lang={lang === 'en' ? 'en' : 'cs'} memberArea />;
}
