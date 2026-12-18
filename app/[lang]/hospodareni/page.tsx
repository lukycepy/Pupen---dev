import React from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { SiteModule } from '@/lib/content';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';
import { summarizeFinance } from '@/lib/showcase';
import { loadShowcase } from '@/lib/showcase-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  return { title: (await getDictionary((await params).lang)).showcasePage.finance.title };
}

/** Veřejný přehled hospodaření (WEB-013): jen roční součty po kategoriích, žádné jednotlivé platby ani jména. */
export default async function FinancePage({ params }: { params: Promise<{ lang: string }> }) {
  const lang = normalizeLocale((await params).lang);
  await ensureModuleVisible('showcase' as SiteModule, lang, `/${lang}/hospodareni`);
  if (!(await loadShowcase().catch(() => null))?.finance_public) notFound();
  const t = (await getDictionary(lang)).showcasePage.finance;
  const year = new Date().getFullYear();
  const supabase = getServerSupabase();
  const years = await Promise.all([year, year - 1].map(async (y) => {
    const { data } = await supabase.from('fin_transactions').select('amount, category').gte('booked_on', `${y}-01-01`).lte('booked_on', `${y}-12-31`).limit(20000);
    return { year: y, ...summarizeFinance((data ?? []) as { amount: number; category: string }[]) };
  }));
  const money = (n: number) => `${n.toLocaleString(lang === 'en' ? 'en-GB' : 'cs-CZ', { maximumFractionDigits: 0 })} Kč`;
  return (
    <div className="workspace mx-auto max-w-2xl space-y-6 px-4 py-10 text-black dark:text-white">
      <h1 className="border-b-2 border-black pb-5 text-3xl font-extrabold tracking-tight dark:border-white">{t.title}</h1>
      <p className="text-sm font-medium">{t.intro}</p>
      {years.filter((y) => y.income.length || y.expense.length).map((y) => (
        <section key={y.year} className="space-y-3 rounded-2xl border-2 border-black p-5 dark:border-white">
          <h2 className="text-2xl font-extrabold">{y.year}</h2>
          {(['income', 'expense'] as const).map((side) => (
            <table key={side} className="w-full text-sm">
              <caption className="text-left font-extrabold">{t[side]}: {money(y[side].reduce((a, b) => a + b.amount, 0))}</caption>
              <tbody>
                {y[side].map((r) => (
                  <tr key={r.category} className="border-b border-stone-300 dark:border-stone-700"><th scope="row" className="py-1 text-left font-medium">{(t.categories as Record<string, string>)[r.category] ?? r.category}</th><td className="py-1 text-right font-bold">{money(r.amount)}</td></tr>
                ))}
              </tbody>
            </table>
          ))}
        </section>
      ))}
    </div>
  );
}
