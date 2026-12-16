import React from 'react';
import type { Metadata } from 'next';
import type { SiteModule } from '@/lib/content';
import { fmt } from '@/lib/format';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';
import { getServerSupabase } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { robots: { index: false }, referrer: 'no-referrer' };

/**
 * Veřejné ověření pravosti (DOC-003). Vědomá výjimka z pravidla 7: service role bez přihlášení, jen po znalosti
 * náhodného kódu z dokumentu; ven jde pouze to, co je na dokumentu vytištěné.
 */
export default async function VerifyPage({ params }: { params: Promise<{ lang: string; code: string }> }) {
  const { lang: raw, code } = await params;
  const lang = normalizeLocale(raw);
  await ensureModuleVisible('office' as SiteModule, lang, `/${lang}/overeni`);
  const t = (await getDictionary(lang)).officePage;
  const { data } = /^[A-F0-9]{16}$/.test(code)
    ? await getServerSupabase().from('doc_issued').select('number, title, recipient_name, created_at, revoked_at').eq('code', code).maybeSingle()
    : { data: null };
  const date = (d: string) => new Date(d).toLocaleDateString(lang === 'en' ? 'en-GB' : 'cs-CZ', { timeZone: 'Europe/Prague' });
  const state = !data ? 'unknown' : data.revoked_at ? 'revoked' : 'valid';
  return (
    <div className="mx-auto max-w-lg px-4 py-12 text-black dark:text-white">
      <article className={`space-y-3 rounded-2xl border-4 p-6 ${state === 'valid' ? 'border-green-600 dark:border-green-500' : 'border-red-600 dark:border-red-500'}`}>
        <h1 className="text-2xl font-extrabold">{t.states[state]}</h1>
        {data ? (
          <>
            <p className="text-lg font-bold">{data.title}</p>
            {data.recipient_name ? <p className="font-bold">{data.recipient_name}</p> : null}
            <p className="text-sm">{data.number} · {fmt(t.issuedOn, { date: date(data.created_at as string) })}</p>
            {data.revoked_at ? <p className="text-sm font-bold">{fmt(t.revokedOn, { date: date(data.revoked_at as string) })}</p> : null}
          </>
        ) : null}
      </article>
    </div>
  );
}
