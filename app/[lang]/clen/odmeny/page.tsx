import { redirect } from 'next/navigation';

/** Zkratka na záložku Odměny a komunita v členském portálu. */
export default async function RewardsRedirect({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  redirect(`/${lang === 'en' ? 'en' : 'cs'}/clen#rewards`);
}
