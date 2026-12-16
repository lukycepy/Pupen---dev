import React from 'react';
import { redirect } from 'next/navigation';
import Notices from './Notices';
import { getSessionUser } from '@/lib/auth';
import type { SiteModule } from '@/lib/content';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';

export const dynamic = 'force-dynamic';

export default async function Page({ params }: { params: Promise<{ lang: string }> }) {
  const lang = normalizeLocale((await params).lang);
  await ensureModuleVisible('newsletter' as SiteModule, lang, `/${lang}/clen/oznameni`);
  const session = await getSessionUser();
  if (!session) redirect(`/${lang}/prihlaseni?next=/${lang}/clen/oznameni`);
  const t = (await getDictionary(lang)).newsletterPage;
  return (
    <div className="workspace mx-auto max-w-3xl space-y-6 px-4 py-10 text-black dark:text-white">
      <h1 className="border-b-2 border-black pb-5 text-3xl font-extrabold tracking-tight dark:border-white">{t.noticesTitle}</h1>
      <Notices name={session.profile.full_name ?? ''} email={session.user.email ?? ''} />
    </div>
  );
}
