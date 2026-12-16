'use client';

import Script from 'next/script';

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

/** Widget vloží do formuláře pole `cf-turnstile-response`; bez klíče se nevykreslí. */
export default function Turnstile() {
  if (!SITE_KEY) return null;
  return (
    <>
      <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js" strategy="lazyOnload" />
      <div className="cf-turnstile" data-sitekey={SITE_KEY} data-theme="auto" />
    </>
  );
}

export const turnstileToken = (form: HTMLFormElement) => String(new FormData(form).get('cf-turnstile-response') ?? '') || undefined;
