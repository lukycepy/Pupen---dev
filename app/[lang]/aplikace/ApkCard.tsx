import React from 'react';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { Download, Smartphone } from 'lucide-react';
import { fmt } from '@/lib/format';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';

/** Karta Android aplikace (.apk). Odkaz ke stažení se ukáže jen tehdy, když soubor ve `public/downloads/` opravdu je. */
export default async function ApkCard({ lang }: { lang: string }) {
  const locale = normalizeLocale(lang);
  const t = (await getDictionary(locale)).analyticsPage.app;
  const file = await stat(path.join(process.cwd(), 'public', 'downloads', 'pupen.apk')).catch(() => null);
  const mb = file ? (file.size / 1_048_576).toFixed(1) : '';
  const date = file ? new Intl.DateTimeFormat(locale === 'cs' ? 'cs-CZ' : 'en-GB', { dateStyle: 'medium', timeZone: 'Europe/Prague' }).format(file.mtime) : '';
  return (
    <section className="space-y-4 rounded-[2rem] border-2 border-green-600 p-6 dark:border-green-500" aria-labelledby="apk-title">
      <h2 id="apk-title" className="flex items-center gap-2 text-xl font-extrabold">
        <Smartphone size={22} aria-hidden="true" />
        {t.apkTitle}
      </h2>
      {file ? (
        <>
          <a href="/downloads/pupen.apk" download="pupen.apk" className="inline-flex items-center gap-2 rounded-xl bg-green-700 px-5 py-3 text-sm font-extrabold text-white hover:bg-green-800 focus-visible:ring-2 focus-visible:ring-green-500 dark:bg-green-600 dark:hover:bg-green-500">
            <Download size={18} aria-hidden="true" />
            {t.apkDownload}
          </a>
          <p className="text-xs font-bold text-stone-600 dark:text-stone-300">{fmt(t.apkInfo, { date, size: mb })}</p>
        </>
      ) : (
        <p role="status" className="rounded-xl border-2 border-dashed border-black p-3 text-sm font-bold dark:border-white">{t.apkSoon}</p>
      )}
      <div>
        <h3 className="text-sm font-extrabold">{t.apkFeaturesTitle}</h3>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm font-medium">
          {t.apkFeatures.map((f) => <li key={f}>{f}</li>)}
        </ul>
      </div>
      <div>
        <h3 className="text-sm font-extrabold">{t.apkStepsTitle}</h3>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm font-medium">
          {t.apkSteps.map((s) => <li key={s}>{s}</li>)}
        </ol>
      </div>
    </section>
  );
}
