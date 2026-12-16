/* eslint-disable @next/next/no-img-element -- QR platba je data URI */
import React from 'react';
import { notFound } from 'next/navigation';
import QRCode from 'qrcode';
import { toIban, money, type Invoice } from '@/lib/finance';
import { loadFinConfig } from '@/lib/finance-server';
import { requireFinancePage } from '@/lib/finance-page';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { buildPaymentSpayd } from '@/lib/spayd';
import { getServerSupabase } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false } };

/** Faktura / výzva k platbě (FIN-013) s QR platbou; PDF vznikne tiskem z prohlížeče. */
export default async function InvoicePage({ params }: { params: Promise<{ lang: string; id: string }> }) {
  const { lang: raw, id } = await params;
  await requireFinancePage();
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const t = (await getDictionary(normalizeLocale(raw))).admin.finance;
  const db = getServerSupabase();
  const [invoice, account, config] = await Promise.all([
    db.from('fin_invoices').select('*').eq('id', id).eq('direction', 'issued').maybeSingle(),
    db.from('fin_accounts').select('account_number, iban').eq('kind', 'bank').eq('active', true).order('name').limit(1).maybeSingle(),
    loadFinConfig(),
  ]);
  if (!invoice.data) notFound();
  const i = invoice.data as Invoice;
  const iban = toIban(account.data?.iban || account.data?.account_number || '');
  const qr = iban ? await QRCode.toDataURL(buildPaymentSpayd({ iban, amount: Number(i.amount), variableSymbol: i.vs || null, message: `Faktura ${i.number}` }), { width: 320, margin: 2 }) : '';
  const rows = [
    [t.counterparty, `${i.party_name}${i.party_ico ? `, ${t.ico} ${i.party_ico}` : ''}`],
    [t.description, i.description],
    [t.issuedOn, i.issued_on],
    [t.dueOn, i.due_on],
    [t.accountNumber, account.data?.account_number || iban || ''],
    [t.vs, i.vs],
    [t.amount, money(Number(i.amount))],
  ];
  return (
    <article className="mx-auto max-w-2xl space-y-4 bg-white p-6 text-black">
      <h1 className="text-2xl font-extrabold">{t.invoiceTitle} {i.number}</h1>
      <p className="font-bold">{config.creditor_name}</p>
      <dl className="border-2 border-black text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4 border-b border-black p-2">
            <dt className="font-bold">{k}</dt>
            <dd className="text-right">{v}</dd>
          </div>
        ))}
      </dl>
      {qr ? <img src={qr} alt={t.payQr} width={200} height={200} /> : null}
    </article>
  );
}
