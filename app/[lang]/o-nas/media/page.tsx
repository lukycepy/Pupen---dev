import type { Metadata } from 'next';
import Link from 'next/link';
import { getDictionary } from '@/lib/get-dictionary';
import { getPublicMediaMentions } from '@/lib/pr/media-mentions';
import MediaMentionsList from '@/app/components/MediaMentionsList';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const t = (await getDictionary(lang)).mediaMentions as Record<string, string>;
  return { title: `Pupen – ${t.title}`, description: t.lead };
}

export default async function MediaMentionsPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: raw } = await params;
  const lang = raw === 'en' ? 'en' : 'cs';
  const t = (await getDictionary(lang)).mediaMentions as Record<string, string>;
  const mentions = await getPublicMediaMentions();
  return (
    <div className="bg-white px-5 py-12 text-black dark:bg-black dark:text-white">
      <div className="mx-auto max-w-3xl space-y-8">
        <header className="space-y-3">
          <h1 className="text-4xl font-black tracking-tighter md:text-5xl">{t.title}</h1>
          <p className="text-lg font-medium">{t.lead}</p>
          <Link href={`/${lang}/pro-media`} className="inline-block text-sm font-bold underline">{t.pressKitLink}</Link>
        </header>
        <MediaMentionsList mentions={mentions} lang={lang} t={t} />
      </div>
    </div>
  );
}
