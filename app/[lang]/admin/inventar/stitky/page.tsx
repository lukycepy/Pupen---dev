/* eslint-disable @next/next/no-img-element -- QR kódy jsou lokálně vygenerované data URI */
import React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import QRCode from 'qrcode';
import { getSessionUser } from '@/lib/auth';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { effectiveAccess } from '@/lib/rbac';
import { getServerSupabase } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false } };

/** Rozměry štítků v mm (INV-049): archy A4 a jednotlivé štítky 62 mm. */
const FORMATS = {
  'a4-24': { cols: 3, width: 70, height: 37 },
  'a4-65': { cols: 5, width: 38, height: 21 },
  '62mm': { cols: 1, width: 62, height: 29 },
} as const;

export default async function LabelsPage({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<{ format?: string }> }) {
  const lang = normalizeLocale((await params).lang);
  const session = await getSessionUser();
  if (!session || effectiveAccess(session.profile, 'inventory') === null) notFound();
  const requested = (await searchParams).format ?? '';
  const list = requested === 'seznam';
  const format = requested in FORMATS ? (requested as keyof typeof FORMATS) : 'a4-24';
  const size = FORMATS[format];
  const t = (await getDictionary(lang)).admin.inventory;
  const { data } = await getServerSupabase().from('inv_items').select('id, name, qr_token, location, room, owner, quantity, serial_number, status').neq('status', 'retired').order('name').limit(1000);
  const labels = await Promise.all(
    (list ? [] : (data ?? [])).map(async (item) => ({ ...item, qr: await QRCode.toDataURL(`${getPublicBaseUrl()}/${lang}/admin/inventar/skener?token=${item.qr_token}`, { width: 240, margin: 0 }) })),
  );
  return (
    <div className="bg-white p-4 text-black">
      <nav className="mb-4 flex flex-wrap gap-3 text-sm font-bold print:hidden">
        <span>{t.labelFormat}:</span>
        {Object.keys(FORMATS).map((key) => (
          <Link key={key} href={`?format=${key}`} aria-current={!list && key === format ? 'page' : undefined} className={!list && key === format ? 'underline' : ''}>
            {key}
          </Link>
        ))}
        <Link href="?format=seznam" aria-current={list ? 'page' : undefined} className={list ? 'underline' : ''}>
          {t.listFormat}
        </Link>
        <span>{t.labelHint}</span>
      </nav>
      {list ? (
        // INV-021: inventurní seznam pro tisk do PDF.
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b-2 border-black">
              {[t.fields.name, t.fields.owner, t.fields.quantity, t.fields.location, t.fields.serial_number, t.fields.status].map((h) => (
                <th key={h} scope="col" className="p-1">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(data ?? []).map((i) => (
              <tr key={i.id} className="border-b border-black">
                <td className="p-1">{i.name}</td>
                <td className="p-1">{t.owners[i.owner as keyof typeof t.owners]}</td>
                <td className="p-1">{i.quantity}</td>
                <td className="p-1">{i.room} {i.location}</td>
                <td className="p-1">{i.serial_number}</td>
                <td className="p-1">{t.statuses[i.status as keyof typeof t.statuses]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${size.cols}, ${size.width}mm)` }}>
        {labels.map((l) => (
          <div key={l.id} style={{ width: `${size.width}mm`, height: `${size.height}mm`, breakInside: 'avoid' }} className="flex items-center gap-1 overflow-hidden p-1">
            <img src={l.qr} alt="" style={{ height: `${size.height - 3}mm`, width: `${size.height - 3}mm` }} />
            <span className="min-w-0 text-[8px] font-bold leading-tight">
              {l.name}
              <span className="block font-normal">
                {l.room} {l.location}
              </span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
