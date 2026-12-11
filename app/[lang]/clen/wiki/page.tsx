import { redirect } from 'next/navigation';

/** Zkratka na záložku Pupen Wiki v členském portálu. */
export default async function WikiRedirect({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  redirect(`/${lang === 'en' ? 'en' : 'cs'}/clen#wiki`);
}
