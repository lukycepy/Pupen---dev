// app/[lang]/layout.tsx
import SkipLink from './components/SkipLink';
import { notFound } from 'next/navigation';
import type { Metadata, Viewport } from 'next';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { DictionaryProvider } from '@/app/context/DictionaryContext';
import type { Dictionary, Locale } from '@/lib/dictionary-types';


// Import komponent
import Navbar from './components/Navbar'
import { getPublicSitePages } from '@/lib/site/public-config-server'
import Footer from './components/Footer' 
import CookieBanner from './components/CookieBanner'
import Banner from './components/Banner'
import FAQWidget from './components/FAQWidget'
import PublicChrome from './components/PublicChrome'
import ReadOnlyBanner from './components/ReadOnlyBanner'
import { AuthHashRedirect } from '@/components/AuthHashRedirect';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import GlobalCommandPalette from '@/app/components/CommandPalette';
import AccessibilityPanel from './components/AccessibilityPanel';
import PiAssistantWidget from '@/app/components/PiAssistantWidget';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const locale = lang === 'en' ? 'en_US' : 'cs_CZ';
  const canonical = `/${lang}`;
  const ogImage = '/img/prezentace_pupen.jpg';
  const baseUrl = getPublicBaseUrl();

  return {
    title: {
      default: 'Studentský spolek Pupen, z.s.',
      template: '%s | Studentský spolek Pupen, z.s.',
    },
    description: 'Oficiální web Studentského spolku Pupen, z.s. na FAPPZ ČZU.',
    metadataBase: new URL(baseUrl),
    keywords: ['Pupen', 'FAPPZ', 'ČZU', 'spolek', 'studenti', 'Suchdol'],
    authors: [{ name: 'Studentský spolek Pupen, z.s.' }],
    creator: 'Studentský spolek Pupen, z.s.',
    publisher: 'Studentský spolek Pupen, z.s.',
    formatDetection: {
      email: false,
      address: false,
      telephone: false,
    },
    alternates: {
      canonical,
      languages: {
        'cs': `${baseUrl}/cs`,
        'en': `${baseUrl}/en`,
        'x-default': `${baseUrl}/cs`
      },
    },
    openGraph: {
      title: 'Studentský spolek Pupen | FAPPZ ČZU',
      description: 'Přidej se k nám a zažij nejlepší studentská léta na ČZU.',
      url: `${baseUrl}${canonical}`,
      siteName: 'Studentský spolek Pupen, z.s.',
      locale,
      type: 'website',
      images: [{ url: ogImage }],
    },
    twitter: {
      card: 'summary_large_image',
      title: 'Studentský spolek Pupen | FAPPZ ČZU',
      description: 'Přidej se k nám a zažij nejlepší studentská léta na ČZU.',
      images: [ogImage],
    },
    robots: 'index, follow',
    icons: {
      icon: '/favicon.ico',
      apple: '/apple-icon.png',
    },
    manifest: '/manifest.json',
  };
}

export const viewport: Viewport = {
  themeColor: '#16a34a',
  width: 'device-width',
  initialScale: 1,
}

// Konfigurace webu se čte při SSR; stránku přegenerujeme nejpozději po 30 s (ISR).
export const revalidate = 30;

export async function generateStaticParams() {
  return [{ lang: 'cs' }, { lang: 'en' }]
}

export default async function RootLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: Promise<{ lang: string }>
}) {
  // 1. Rozbalení parametrů (Next.js 15)
  const { lang } = await params;
  // Jen podporované jazyky. Proxy cesty `/api/*` záměrně nepřesměrovává, takže bez této kontroly
  // `/api/changelog`, `/api/kontakt` … vykreslily stránku webu s lang="api" (HTML 200 místo 404).
  if (lang !== 'cs' && lang !== 'en') notFound();
  const locale = normalizeLocale(lang);
  
  // 2. Načtení slovníku podle aktuálního jazyka
  let dict: Dictionary;
  try {
    dict = await getDictionary(locale);
  } catch {
    dict = await getDictionary('cs');
  }
  const sitePages = await getPublicSitePages();

  return (
    // Providers (React Query, toasty, RouteLoadingBar, ScrollToTop) obaluje už kořenový app/layout.tsx.
    // Druhá vrstva tady zdvojovala indikátor načítání i scroll na začátek stránky.
    <DictionaryProvider lang={locale as Locale} dict={dict}>
        <AuthHashRedirect lang={locale} />
        <SkipLink label={dict.common.skipToContent} />
        <div data-pupen-read-only>
          <ReadOnlyBanner lang={lang} dict={dict.readOnlyMode} />
        </div>
        <div data-pupen-banner>
          <PublicChrome><Banner lang={lang} dict={dict.homePage} /></PublicChrome>
        </div>
        <div data-pupen-navbar>
          <PublicChrome><Navbar lang={lang} dict={dict.nav || {}} initialPages={sitePages} /></PublicChrome>
        </div>

        <div className="flex flex-col min-h-screen">
          <main id="main-content" className="flex-grow">
            {children}
          </main>

          <div data-pupen-footer>
            <PublicChrome><Footer lang={lang} dict={dict.footer} /></PublicChrome>
          </div>
        </div>

        <div data-pupen-cookie>
          <PublicChrome><CookieBanner lang={lang} dict={dict} /></PublicChrome>
        </div>
        <div data-pupen-faq>
          <PublicChrome><FAQWidget lang={lang} /></PublicChrome>
        </div>
        <PublicChrome><PiAssistantWidget lang={locale} /></PublicChrome>
        <GlobalCommandPalette lang={locale} />
        <AccessibilityPanel lang={locale as Locale} />
    </DictionaryProvider>
  )
}
