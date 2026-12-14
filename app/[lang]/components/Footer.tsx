import Link from 'next/link';
import Image from 'next/image';
import { Instagram, Facebook, Mail, MapPin } from 'lucide-react';
import type { Dictionary, Locale } from '@/lib/dictionary-types';
import { SiteContactEmailLink, SiteName } from '@/app/components/site/SiteText';

interface FooterProps {
  lang: Locale;
  nav: Dictionary['nav'];
  dict: Dictionary['footer'];
}

const SOCIAL_LINKS = [
  { href: 'https://instagram.com/pupenfappz/', label: 'Instagram', Icon: Instagram },
  { href: 'https://facebook.com/pupenfappz/', label: 'Facebook', Icon: Facebook },
];

export default function Footer({ lang, nav, dict }: FooterProps) {
  const menu = [
    { href: `/${lang}`, label: nav.home },
    { href: `/${lang}#akce`, label: nav.events },
    { href: `/${lang}#novinky`, label: nav.news },
    { href: `/${lang}#o-nas`, label: nav.about },
    { href: `/${lang}#kontakt`, label: nav.contact },
  ];

  return (
    <footer className="bg-black text-white pt-16 pb-16 border-t-2 border-white font-sans">
      <div className="max-w-7xl mx-auto px-6">
        <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-12 mb-16">
          {/* Značka a popis */}
          <div className="lg:col-span-1">
            <Link href={`/${lang}`} className="flex items-center gap-3 text-white mb-6 group w-fit">
              <span className="relative block h-12 w-12 shrink-0 transition-transform duration-300 group-hover:scale-105">
                <Image src="/logo.png" alt={nav.logoAlt} fill sizes="48px" className="logo-outline-always object-contain" />
              </span>
              <span className="font-black text-lg leading-tight tracking-tight text-white group-hover:text-green-500 transition-colors">
                <SiteName fallback="Studentský spolek Pupen, z.s." />
              </span>
            </Link>
            <p className="text-sm leading-relaxed text-white/85">{dict.description}</p>
          </div>

          {/* Menu */}
          <div>
            <h3 className="text-white font-bold mb-6 text-sm uppercase tracking-wider">{dict.menuTitle}</h3>
            <ul className="space-y-3 text-sm">
              {menu.map((item) => (
                <li key={item.href}>
                  <Link href={item.href} className="text-white hover:text-green-500 transition duration-300">
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Kontakt */}
          <div>
            <h3 className="text-white font-bold mb-6 text-sm uppercase tracking-wider">{dict.findUs}</h3>
            <ul className="space-y-4 text-sm">
              <li className="flex items-start gap-3 text-white">
                <MapPin className="w-5 h-5 text-green-600 shrink-0 mt-0.5" aria-hidden="true" />
                <span className="whitespace-pre-line">{dict.address}</span>
              </li>
              <li className="flex items-center gap-3">
                <Mail className="w-5 h-5 text-green-600 shrink-0" aria-hidden="true" />
                <SiteContactEmailLink fallback={dict.contactEmail} className="text-white hover:text-green-500 transition" />
              </li>
            </ul>
          </div>

          {/* Sociální sítě */}
          <div>
            <h3 className="text-white font-bold mb-6 text-sm uppercase tracking-wider">{dict.followTitle}</h3>
            <div className="flex gap-4">
              {SOCIAL_LINKS.map(({ href, label, Icon }) => (
                <a
                  key={href}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={label}
                  className="bg-black border-2 border-white p-2.5 rounded-full hover:bg-green-600 hover:border-green-600 hover:text-white transition duration-300"
                >
                  <Icon size={20} />
                </a>
              ))}
            </div>
          </div>
        </div>

        <div className="pt-8 border-t border-white/30 text-xs text-white flex flex-col items-center gap-3 md:flex-row md:justify-between">
          <p className="text-center md:text-left">
            © {new Date().getFullYear()} <SiteName fallback="Studentský spolek Pupen, z.s." /> {dict.rights}
          </p>
          <Link href={`/${lang}/ochrana-osobnich-udaju`} className="font-bold text-white underline-offset-4 hover:text-green-500 hover:underline transition">
            {dict.privacy}
          </Link>
        </div>
      </div>
    </footer>
  );
}
