// app/[lang]/layout.tsx
import AppTabBar from '@/app/components/site/AppTabBar';
import SeasonStripe from '@/app/components/site/SeasonStripe';
import AppShell from '@/app/components/pwa/AppShell';
import SkipLink from './components/SkipLink';
import { notFound } from 'next/navigation';
import type { Metadata, Viewport } from 'next';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { DictionaryProvider } from '@/app/context/DictionaryContext';
import { AuthProvider } from '@/app/context/AuthContext';
import SiteBanner from '@/app/components/site/SiteBanner';
import SiteSearch from '@/app/components/site/SiteSearch';
import type { Dictionary, Locale } from '@/lib/dictionary-types';


import Navbar from './components/Navbar';
import Footer from './components/Footer';
import { getPublicBaseUrl } from '@/lib/public-base-url';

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
      images: [{ url: ogImage, width: 2000, height: 1333, alt: 'Studentský spolek Pupen, z.s.' }],
    },
    twitter: {
      card: 'summary_large_image',
      title: 'Studentský spolek Pupen | FAPPZ ČZU',
      description: 'Přidej se k nám a zažij nejlepší studentská léta na ČZU.',
      images: [ogImage],
    },
    robots: baseUrl.includes('sandbox') ? 'noindex, nofollow' : 'index, follow',
    icons: {
      icon: [{ url: '/favicon.ico' }, { url: '/logo.png', type: 'image/png' }],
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

  return (
    // Providers (React Query, toasty, RouteLoadingBar) obaluje už kořenový app/layout.tsx.
    <DictionaryProvider lang={locale as Locale} dict={dict}>
      <AuthProvider>
        <SkipLink label={dict.common.skipToContent} />
        <Navbar lang={locale} dict={dict.nav} />
        <SiteBanner />
        <SeasonStripe lang={locale} />
        <SiteSearch />
        <AppShell />
        <div className="flex flex-col min-h-screen">
          <main id="main-content" className="flex-grow">
            {children}
          </main>
          <Footer lang={locale} nav={dict.nav} dict={dict.footer} />
            <AppTabBar />
        </div>
      </AuthProvider>
    </DictionaryProvider>
  );
}
