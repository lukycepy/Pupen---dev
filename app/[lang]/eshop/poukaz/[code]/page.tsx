import React from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import PrintButton from '../../PrintButton';
import { fmt } from '@/lib/format';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ORDER_TOKEN_RE, loadOrders } from '@/lib/shop-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { robots: { index: false }, referrer: 'no-referrer' };

/** Dárkový poukaz k tisku nebo uložení do PDF (SHP-031). Přístup jen s tokenem objednávky, ze které vznikl. */
export default async function VoucherPage({ params, searchParams }: { params: Promise<{ lang: string; code: string }>; searchParams: Promise<{ t?: string }> }) {
  const { lang: raw, code } = await params;
  const token = (await searchParams).t ?? '';
  if (!ORDER_TOKEN_RE.test(token)) notFound();
  const [order] = await loadOrders({ token }).catch(() => []);
  if (!order) notFound();
  const { data } = await getServerSupabase().from('shop_codes').select('code, value, balance, recipient, message, valid_until').eq('code', code).eq('order_id', order.id).maybeSingle();
  if (!data) notFound();
  const lang = normalizeLocale(raw);
  const t = (await getDictionary(lang)).shopPage;
  return (
    <div className="mx-auto max-w-xl space-y-4 px-4 py-10">
      <article className="space-y-3 rounded-[2.5rem] border-4 border-green-600 bg-white p-8 text-center text-black">
        <p className="text-sm font-black uppercase tracking-widest">{t.voucherTitle}</p>
        <p className="text-5xl font-extrabold">{data.value} Kč</p>
        {data.recipient ? <p className="text-xl font-bold">{data.recipient}</p> : null}
        {data.message ? <p className="whitespace-pre-line">{data.message}</p> : null}
        <p className="font-mono text-2xl font-bold">{data.code}</p>
        {data.valid_until ? <p className="text-sm">{fmt(t.validUntil, { date: new Date(data.valid_until).toLocaleDateString(lang === 'en' ? 'en-GB' : 'cs-CZ', { timeZone: 'Europe/Prague' }) })}</p> : null}
        {data.balance !== data.value ? <p className="text-sm font-bold">{fmt(t.balance, { amount: data.balance })}</p> : null}
      </article>
      <PrintButton label={t.print} />
    </div>
  );
}
