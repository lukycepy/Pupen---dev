'use client';

import { usePublicSiteSettings } from './usePublicSiteSettings';

/** Název webu ze site_settings (do načtení a při chybě výchozí text). */
export function SiteName({ fallback }: { fallback: string }) {
  const { data } = usePublicSiteSettings();
  return <>{data?.name || fallback}</>;
}

/** Odkaz na kontaktní e-mail ze site_settings. */
export function SiteContactEmailLink({ fallback, className }: { fallback: string; className?: string }) {
  const { data } = usePublicSiteSettings();
  const email = data?.contact_email || fallback;
  return (
    <a href={`mailto:${email}`} className={className}>
      {email}
    </a>
  );
}

/** Kontaktní e-mail jako text (např. v zásadách ochrany osobních údajů). */
export function SiteContactEmail({ fallback }: { fallback: string }) {
  const { data } = usePublicSiteSettings();
  return <>{data?.contact_email || fallback}</>;
}
