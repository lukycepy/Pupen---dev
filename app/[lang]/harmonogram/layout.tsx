import type { Metadata } from 'next';
import ModuleGate from '@/app/components/ModuleGate';
import { enforcePageModule } from '@/lib/site/modules-server';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const en = lang === 'en';
  const title = en ? 'Academic year schedule' : 'Harmonogram akademického roku';
  const description = en
    ? 'Exam periods, holidays, open days, state exams and deadlines at CZU and FAPPZ in one place.'
    : 'Zkouškové, prázdniny, dny otevřených dveří, státnice a termíny ČZU a FAPPZ přehledně na jednom místě.';
  return {
    title,
    description,
    alternates: { canonical: `/${lang}/harmonogram`, languages: { 'cs-CZ': '/cs/harmonogram', 'en-US': '/en/harmonogram' } },
    openGraph: { title, description, url: `/${lang}/harmonogram`, type: 'website' },
    twitter: { card: 'summary_large_image', title, description },
  };
}

export default async function HarmonogramLayout({ children, params }: { children: React.ReactNode; params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  const visibility = await enforcePageModule('harmonogram');
  return <ModuleGate visibility={visibility} lang={lang}>{children}</ModuleGate>;
}
