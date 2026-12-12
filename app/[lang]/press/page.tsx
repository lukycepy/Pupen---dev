import { redirect } from 'next/navigation';

/** /press → press kit a zmínky v médiích (/pro-media). */
export default async function PressRedirect({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  redirect(`/${lang === 'en' ? 'en' : 'cs'}/pro-media`);
}
