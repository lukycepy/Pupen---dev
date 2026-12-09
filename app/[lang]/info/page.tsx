'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useParams } from 'next/navigation';
import { ArrowRight, Facebook, Instagram, Mail, Info, Users } from 'lucide-react';
import InlinePulse from '@/app/components/InlinePulse';
import ThemeToggleButton from '@/app/components/ThemeToggleButton';
import { richTextToClientHtml } from '@/lib/richtext-client';
import type { OnepageConfig, PublicSiteMode } from '@/lib/site/public-mode';
import { DEFAULT_ONEPAGE_CONFIG } from '@/lib/site/public-mode';
import { getCachedPublicSiteConfig } from '@/lib/site/public-config-client';
import './info.css';

type SiteConfig = {
  public_mode?: PublicSiteMode;
  mode_active?: boolean;
  onepage_active?: boolean;
  onepage?: OnepageConfig | null;
};

function safeHref(value: string, fallback: string) {
  const text = String(value || '').trim();
  if (!text) return fallback;
  if (text.startsWith('/')) return text;
  if (/^https?:\/\//i.test(text) || /^mailto:/i.test(text)) return text;
  return fallback;
}

function localizeInternalHref(href: string, lang: string) {
  if (!href.startsWith('/')) return href;
  if (href === '/cs/prihlaska' || href === '/en/prihlaska') return `/${lang}/prihlaska`;
  if (href === '/cs/kontakt' || href === '/en/kontakt') return `/${lang}/kontakt`;
  return href;
}

export default function InfoPage() {
  const params = useParams();
  const lang = (params?.lang as string) || 'cs';
  const isEn = lang === 'en';
  const [cfg, setCfg] = useState<SiteConfig | null>(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const json = await getCachedPublicSiteConfig();
      if (mounted) setCfg((json?.config || null) as SiteConfig | null);
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const onepage = useMemo(() => ({ ...DEFAULT_ONEPAGE_CONFIG, ...(cfg?.onepage || {}) }), [cfg]);
  const otherLang = isEn ? 'cs' : 'en';
  const primaryHref = localizeInternalHref(safeHref(onepage.primary_href, `/${lang}/prihlaska`), lang);
  const secondaryHref = localizeInternalHref(safeHref(onepage.secondary_href, `/${lang}/kontakt`), lang);
  const instagramHref = safeHref(onepage.instagram_url, '');
  const facebookHref = safeHref(onepage.facebook_url, '');
  const contactEmail = String(onepage.contact_email || DEFAULT_ONEPAGE_CONFIG.contact_email).trim();

  const copy = {
    badge: isEn ? onepage.badge_en : onepage.badge_cs,
    title: isEn ? onepage.title_en : onepage.title_cs,
    intro: isEn ? onepage.intro_en : onepage.intro_cs,
    about: richTextToClientHtml(isEn ? onepage.about_en : onepage.about_cs),
    membership: richTextToClientHtml(isEn ? onepage.membership_en : onepage.membership_cs),
    contacts: richTextToClientHtml(isEn ? onepage.contacts_en : onepage.contacts_cs),
    status: richTextToClientHtml(isEn ? onepage.status_en : onepage.status_cs),
    primaryLabel: isEn ? onepage.primary_label_en : onepage.primary_label_cs,
    secondaryLabel: isEn ? onepage.secondary_label_en : onepage.secondary_label_cs,
    aboutTitle: isEn ? 'About the association' : 'O spolku',
    membershipTitle: isEn ? 'Membership' : 'Členství',
    contactsTitle: isEn ? 'Contacts' : 'Kontakty',
    statusTitle: isEn ? 'Status info' : 'Status info',
    socialsTitle: isEn ? 'Social channels' : 'Sociální sítě',
  };

  // Pozn.: globals.css přemapovává zinc/stone/gray utility na binární černou/bílou
  // (light přes @layer, dark přes !important). Stránka proto používá vlastní
  // třídy `info-*` s CSS proměnnými, aby kontrast nezávisel na těchto přepisech.
  const linkButtonClass = 'info-btn-outline inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition';
  const utilityButtonClass =
    'info-btn-ghost inline-flex h-9 min-w-9 items-center justify-center rounded-lg border px-2.5 text-xs font-bold uppercase tracking-wider transition';

  const sections: { key: string; title: string; icon: React.ReactNode; html: string; extra?: React.ReactNode }[] = [
    { key: 'about', title: copy.aboutTitle, icon: <Users size={16} />, html: copy.about },
    { key: 'membership', title: copy.membershipTitle, icon: <ArrowRight size={16} />, html: copy.membership },
    {
      key: 'contacts',
      title: copy.contactsTitle,
      icon: <Mail size={16} />,
      html: copy.contacts,
      extra: (
        <div className="mt-5 space-y-4">
          <a href={`mailto:${contactEmail}`} className={linkButtonClass}>
            <Mail size={14} className="shrink-0" />
            <span className="break-all">{contactEmail}</span>
          </a>
          {(instagramHref || facebookHref) && (
            <div>
              <div className="info-muted mb-2 text-xs font-semibold uppercase tracking-wider">{copy.socialsTitle}</div>
              <div className="flex flex-wrap gap-2">
                {instagramHref ? (
                  <a href={instagramHref} target="_blank" rel="noreferrer" className={linkButtonClass}>
                    <Instagram size={14} />
                    Instagram
                  </a>
                ) : null}
                {facebookHref ? (
                  <a href={facebookHref} target="_blank" rel="noreferrer" className={linkButtonClass}>
                    <Facebook size={14} />
                    Facebook
                  </a>
                ) : null}
              </div>
            </div>
          )}
        </div>
      ),
    },
    { key: 'status', title: copy.statusTitle, icon: <Info size={16} />, html: copy.status },
  ];

  return (
      <div className="pupen-info min-h-screen">
        <header className="info-divider border-b">
          <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-4 px-6 py-4">
            <div className="flex min-w-0 items-center gap-2.5">
              <Image src="/logo.png" alt="Logo Pupen" width={32} height={32} className="info-logo-img block h-8 w-8 shrink-0 object-contain" />
              <span className="info-fg truncate text-sm font-bold leading-none">Studentský spolek Pupen, z.s.</span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Link href={`/${otherLang}/info`} className={utilityButtonClass} aria-label={isEn ? 'Česky' : 'English'}>
                {otherLang.toUpperCase()}
              </Link>
              <ThemeToggleButton testId="info-theme-toggle" className={utilityButtonClass} />
            </div>
          </div>
        </header>

        {!cfg ? (
          <div className="mx-auto flex min-h-[60vh] max-w-3xl items-center justify-center px-6">
            <span className="info-muted inline-flex items-center gap-3 text-sm font-medium">
              <InlinePulse className="info-pulse" size={12} />
              {isEn ? 'Loading onepage...' : 'Načítám onepage...'}
            </span>
          </div>
        ) : (
          <main className="mx-auto w-full max-w-3xl px-6 pb-20">
            <section className="py-14 md:py-20">
              <h1 className="info-fg text-4xl font-black tracking-tight md:text-5xl">{copy.title}</h1>
              {copy.intro ? <p className="info-muted mt-5 max-w-2xl text-lg leading-relaxed">{copy.intro}</p> : null}
              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <Link
                  href={primaryHref}
                  className="info-btn-primary inline-flex items-center justify-center gap-2 rounded-lg px-5 py-3 text-sm font-semibold transition"
                >
                  {copy.primaryLabel}
                  <ArrowRight size={16} />
                </Link>
                <Link
                  href={secondaryHref}
                  className="info-btn-outline inline-flex items-center justify-center rounded-lg px-5 py-3 text-sm font-semibold transition"
                >
                  {copy.secondaryLabel}
                </Link>
              </div>
            </section>

            <div className="grid gap-4 md:grid-cols-2">
              {sections.map((s) => (
                <section key={s.key} className="info-card min-w-0 rounded-2xl p-6 md:p-7">
                  <h2 className="info-fg mb-4 flex items-center gap-2 text-sm font-bold uppercase tracking-wider">
                    <span className="info-accent-text">{s.icon}</span>
                    {s.title}
                  </h2>
                  <div className="prose max-w-none break-words leading-relaxed" dangerouslySetInnerHTML={{ __html: s.html }} />
                  {s.extra}
                </section>
              ))}
            </div>
          </main>
        )}
      </div>
  );
}
