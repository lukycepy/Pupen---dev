import { visibleShowcase } from '@/lib/showcase-server';
import { getDictionary } from '@/lib/get-dictionary';

const STYLE = { christmas: '🎄', semester: '🎓', april: '🙃' } as const;

/** Sezónní proužek (WEB-051): jen ozdoba a krátký pozdrav, vzhled webu nemění. */
export default async function SeasonStripe({ lang }: { lang: string }) {
  const season = (await visibleShowcase())?.season;
  if (!season || season === 'none') return null;
  const t = (await getDictionary(lang)).showcasePage.seasons;
  return (
    <p className="border-b-2 border-green-600 px-4 py-1 text-center text-sm font-bold text-black dark:border-green-500 dark:text-white">
      <span aria-hidden="true">{STYLE[season]} </span>{t[season]}
    </p>
  );
}
