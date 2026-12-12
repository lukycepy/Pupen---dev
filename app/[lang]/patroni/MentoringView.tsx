import Link from 'next/link';
import { getDictionary } from '@/lib/get-dictionary';
import MentoringClient from './MentoringClient';

/** Společný obsah veřejné stránky /patroni a členské /clen/patron. */
export default async function MentoringView({ lang, memberArea = false }: { lang: 'cs' | 'en'; memberArea?: boolean }) {
  const t = (await getDictionary(lang)).mentoring;
  return (
    <div className="min-h-screen bg-stone-50 px-6 py-24">
      <div className="mx-auto max-w-4xl space-y-10">
        {memberArea ? <Link href={`/${lang}/clen`} className="text-xs font-black uppercase tracking-widest underline">← {t.backToMember}</Link> : null}
        <div className="space-y-3 text-center">
          <h1 className="text-5xl font-black uppercase tracking-tighter text-stone-900">{t.title}</h1>
          <p className="text-lg font-medium text-stone-500">{t.intro}</p>
        </div>
        <section className="rounded-3xl border bg-white p-8 shadow-sm">
          <h2 className="mb-4 text-2xl font-black text-stone-900">{t.howTitle}</h2>
          <ol className="list-decimal space-y-2 pl-5 font-medium text-stone-700">
            <li>{t.how1}</li>
            <li>{t.how2}</li>
            <li>{t.how3}</li>
          </ol>
        </section>
        <MentoringClient defaultRole={memberArea ? 'mentor' : 'mentee'} />
      </div>
    </div>
  );
}
