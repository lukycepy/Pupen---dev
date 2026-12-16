import React from 'react';
import type { Metadata } from 'next';
import { ShieldCheck } from 'lucide-react';
import { SiteContactEmailLink } from '@/app/components/site/SiteText';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { fmt } from '@/lib/format';
import { PRIVACY_POLICY_EFFECTIVE_DATE, PRIVACY_POLICY_VERSION } from '@/lib/legal';
import MyDataPanel from './MyDataPanel';
import PasskeyPanel from './PasskeyPanel';
import { PURPOSE_COLUMNS, type ProcessingPurpose } from '@/lib/processing';
import { getReaderSupabase } from '@/lib/public-content';
import SessionsPanel from './SessionsPanel';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const dict = await getDictionary(lang);
  return { title: dict.privacy.metaTitle, alternates: { canonical: `/${normalizeLocale(lang)}/ochrana-osobnich-udaju` } };
}

const emailLinkClass = 'font-bold text-green-600 underline-offset-4 hover:underline dark:text-green-400';

/** Vloží odkaz na kontaktní e-mail (ze site_settings) místo `{email}` v textu slovníku. */
function withEmail(template: string, fallbackEmail: string) {
  const [before, after = ''] = template.split('{email}');
  return (
    <>
      {before}
      <SiteContactEmailLink fallback={fallbackEmail} className={emailLinkClass} />
      {after}
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t-2 border-black pt-6 dark:border-white">
      <h2 className="mb-3 text-xl font-extrabold tracking-tight text-black sm:text-2xl dark:text-white">{title}</h2>
      <div className="space-y-3 text-base leading-relaxed text-stone-700 dark:text-stone-300">{children}</div>
    </section>
  );
}

function List({ items }: { items: string[] }) {
  return (
    <ul className="list-disc space-y-2 pl-6 marker:text-green-600 dark:marker:text-green-400">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

/** Veřejné účely z registru (SEC-012); chyba DB nebo chybějící tabulka = sekce se neukáže. */
async function loadPurposes(): Promise<ProcessingPurpose[]> {
  try {
    const supabase = await getReaderSupabase();
    if (!supabase) return [];
    const { data, error } = await supabase.from('processing_purposes').select(PURPOSE_COLUMNS).eq('is_public', true).order('key').abortSignal(AbortSignal.timeout(3000));
    if (error) throw error;
    return (data ?? []) as ProcessingPurpose[];
  } catch (error) {
    console.error('[ochrana-udaju]', error instanceof Error ? error.message : error);
    return [];
  }
}

/** Zásady ochrany osobních údajů (informace dle čl. 13 GDPR). Samoobsluha GDPR je klientský panel. */
export default async function PrivacyPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: rawLang } = await params;
  const lang = normalizeLocale(rawLang);
  const dict = await getDictionary(lang);
  const t = dict.privacy;
  const purposes = await loadPurposes();
  const email = dict.footer.contactEmail;
  const date = new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'cs-CZ', { dateStyle: 'long' }).format(new Date(PRIVACY_POLICY_EFFECTIVE_DATE));

  return (
    <div className="bg-white px-4 py-12 text-black sm:py-20 dark:bg-black dark:text-white">
      <article className="mx-auto max-w-3xl rounded-[2.5rem] border-2 border-black bg-white p-7 sm:p-12 dark:border-white dark:bg-black">
        <div className="mb-4 flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl border-2 border-black bg-white dark:border-white dark:bg-black">
            <ShieldCheck size={20} className="text-green-600 dark:text-green-400" aria-hidden="true" />
          </span>
          <span className="text-xs font-bold uppercase tracking-widest text-green-600 dark:text-green-400">{t.badge}</span>
        </div>
        <h1 className="text-3xl font-extrabold tracking-tight text-black sm:text-5xl dark:text-white">{t.title}</h1>
        <p className="mt-4 text-base leading-relaxed text-stone-700 dark:text-stone-300">{t.intro}</p>
        <p className="mt-2 text-sm font-bold text-stone-500 dark:text-stone-400">{fmt(t.effective, { version: PRIVACY_POLICY_VERSION, date })}</p>

        <div className="mt-10 space-y-8">
          <Section title={t.controllerTitle}>
            <p>{t.controllerText}</p>
          </Section>
          <Section title={t.contactTitle}>
            <p>{withEmail(t.contactText, email)}</p>
          </Section>
          <Section title={t.purposesTitle}>
            <List items={t.purposesItems} />
          </Section>
          {purposes.length ? (
            <Section title={t.registerTitle}>
              <List items={purposes.map((p) => [lang === 'en' ? p.name_en || p.name_cs : p.name_cs, p.data_categories, p.retention].filter(Boolean).join(' · '))} />
            </Section>
          ) : null}
          <Section title={t.legalBasisTitle}>
            <List items={t.legalBasisItems} />
          </Section>
          <Section title={t.recipientsTitle}>
            <p>{t.recipientsText}</p>
          </Section>
          <Section title={t.transfersTitle}>
            <p>{t.transfersText}</p>
          </Section>
          <Section title={t.retentionTitle}>
            <List items={t.retentionItems} />
          </Section>
          <Section title={t.rightsTitle}>
            <List items={t.rightsItems} />
            <p>{withEmail(t.rightsHow, email)}</p>
            <MyDataPanel />
            <SessionsPanel />
            <PasskeyPanel />
          </Section>
          <Section title={t.complaintTitle}>
            <p>{t.complaintText}</p>
          </Section>
          <Section title={t.requirementTitle}>
            <p>{t.requirementText}</p>
          </Section>
          <Section title={t.automatedTitle}>
            <p>{t.automatedText}</p>
          </Section>
          <Section title={t.cookiesTitle}>
            <p>{t.cookiesText}</p>
          </Section>
          <Section title={t.changesTitle}>
            <p>{t.changesText}</p>
          </Section>
        </div>
      </article>
    </div>
  );
}
