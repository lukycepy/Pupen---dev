import React from 'react';
import { cashflow, money, semesterOf, withoutReversed } from '@/lib/finance';
import { requireFinancePage } from '@/lib/finance-page';
import { fmt } from '@/lib/format';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { getServerSupabase } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false } };

/** Finanční zpráva pro valnou hromadu (FIN-029); PDF tiskem z prohlížeče. */
export default async function ReportPage({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<{ year?: string }> }) {
  const lang = normalizeLocale((await params).lang);
  await requireFinancePage();
  const year = Number((await searchParams).year) || new Date().getFullYear();
  const t = (await getDictionary(lang)).admin.finance;
  const { data } = await getServerSupabase().from('fin_transactions').select('id, storno_of, booked_on, amount, category, activity, donation').gte('booked_on', `${year}-01-01`).lte('booked_on', `${year}-12-31`).limit(20000);
  const txs = withoutReversed((data ?? []) as { id: string; storno_of: string | null }[]).map((x) => ({ ...(x as Record<string, unknown>), amount: Number((x as { amount?: unknown }).amount) })) as unknown as { booked_on: string; amount: number; category: string; activity: 'main' | 'side'; donation: null }[];
  const tables: [string, [string, { income: number; expense: number }][]][] = [
    [t.activity, cashflow(txs.map((x) => ({ ...x, booked_on: t.activities[x.activity] })), (k) => k)],
    [t.category, cashflow(txs.map((x) => ({ ...x, booked_on: t.categories[x.category as keyof typeof t.categories] ?? x.category })), (k) => k)],
    [t.cashflowSemesters, cashflow(txs, semesterOf)],
  ];
  const total = cashflow(txs, () => String(year))[0]?.[1] ?? { income: 0, expense: 0 };
  return (
    <article className="mx-auto max-w-3xl space-y-6 bg-white p-6 text-black">
      <h1 className="text-2xl font-extrabold">{fmt(t.reportTitle, { year })}</h1>
      <p className="font-bold">
        {t.income} {money(total.income)} · {t.expense} {money(total.expense)} · {t.result} {money(total.income - total.expense)}
      </p>
      {tables.map(([title, rows]) => (
        <section key={title}>
          <h2 className="font-extrabold">{title}</h2>
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b-2 border-black">
                <th scope="col" className="p-1">{title}</th>
                <th scope="col" className="p-1 text-right">{t.income}</th>
                <th scope="col" className="p-1 text-right">{t.expense}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([name, v]) => (
                <tr key={name} className="border-b border-black">
                  <td className="p-1">{name}</td>
                  <td className="p-1 text-right">{money(v.income)}</td>
                  <td className="p-1 text-right">{money(v.expense)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </article>
  );
}
