import { notFound } from 'next/navigation';
import Link from 'next/link';
import { getPublishedEvent } from '@/lib/events/live';
import { isCloakroomEnabled } from '@/lib/events/cloakroom';
import { getDictionary } from '@/lib/get-dictionary';
import CloakroomClient from './CloakroomClient';

export const dynamic = 'force-dynamic';

export default async function Page({ params }: { params: Promise<{ lang: string; id: string }> }) {
  const { lang: raw, id } = await params;
  const lang = raw === 'en' ? 'en' : 'cs';
  const ev = await getPublishedEvent(id);
  if (!ev) return notFound();
  const [enabled, dict] = await Promise.all([isCloakroomEnabled(id), getDictionary(lang)]);
  const title = lang === 'en' && ev.title_en ? ev.title_en : ev.title;
  return (
    <div className="bg-white px-5 py-10 text-black">
      <div className="mx-auto max-w-xl space-y-6">
        <Link href={`/${lang}/akce/${id}`} className="text-xs font-black uppercase tracking-widest underline">← {title}</Link>
        <h1 className="text-3xl font-black tracking-tighter">{dict.cloakroom.title}</h1>
        <p className="text-sm font-medium text-stone-600">{dict.cloakroom.intro}</p>
        <CloakroomClient eventId={id} enabled={enabled} />
      </div>
    </div>
  );
}
