import Link from 'next/link';

/**
 * Krátké GDPR poučení pod veřejnými formuláři s odkazem na Zásady ochrany osobních údajů
 * (volitelně i na Obchodní podmínky e-shopu). CUST-002.
 */
export default function PrivacyNotice({ lang, shop = false, className = '' }: { lang: string; shop?: boolean; className?: string }) {
  const en = lang === 'en';
  const link = 'font-bold underline underline-offset-2 hover:text-green-700 dark:hover:text-green-400';
  return (
    <p className={`text-[11px] leading-relaxed text-stone-500 dark:text-stone-400 ${className}`}>
      {shop ? (
        en ? (
          <>By placing the order you agree to the <Link href="/en/obchodni-podminky" className={link} target="_blank">Shop Terms and Complaints Policy</Link>. We process your data as described in the <Link href="/en/ochrana-soukromi" className={link} target="_blank">Privacy Policy</Link>.</>
        ) : (
          <>Odesláním objednávky souhlasíte s <Link href="/cs/obchodni-podminky" className={link} target="_blank">Obchodními podmínkami a reklamačním řádem</Link>. Osobní údaje zpracováváme podle <Link href="/cs/ochrana-soukromi" className={link} target="_blank">Zásad ochrany osobních údajů</Link>.</>
        )
      ) : en ? (
        <>We process the data you provide only for this purpose, as described in the <Link href="/en/ochrana-soukromi" className={link} target="_blank">Privacy Policy</Link>.</>
      ) : (
        <>Zadané údaje zpracujeme jen pro tento účel podle <Link href="/cs/ochrana-soukromi" className={link} target="_blank">Zásad ochrany osobních údajů</Link>.</>
      )}
    </p>
  );
}
