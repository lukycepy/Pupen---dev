'use client';

import { Megaphone } from 'lucide-react';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { usePublicSiteSettings } from './usePublicSiteSettings';

/** Informační banner pod navigací. Zapíná a edituje se v Admin → Nastavení & moduly. */
export default function SiteBanner() {
  const lang = useLang();
  const dict = useDictionary();
  const { data } = usePublicSiteSettings();
  const banner = data?.banner;
  const text = (lang === 'en' ? banner?.text_en : banner?.text_cs)?.trim();
  if (!banner?.enabled || !text) return null;

  return (
    <div role="region" aria-label={dict.common.bannerLabel} className="border-b-2 border-black bg-green-600 text-white dark:border-white dark:bg-green-500 dark:text-black">
      <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-3 text-sm font-bold sm:px-6">
        <Megaphone size={18} className="shrink-0" aria-hidden="true" />
        <p className="min-w-0">{text}</p>
      </div>
    </div>
  );
}
