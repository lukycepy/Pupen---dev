'use client';

import React from 'react';
import { useParams } from 'next/navigation';
import { QrCode } from 'lucide-react';
import { useToast } from '@/app/context/ToastContext';
import QrDesigner from '@/app/components/QrDesigner';
import CheckInScanner from './CheckInScanner';

export default function QRTab({ dict, readOnly = false }: { dict: any; readOnly?: boolean }) {
  const { showToast } = useToast();
  const params = useParams();
  const lang = params?.lang === 'en' ? 'en' : 'cs';

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-black text-stone-900 flex items-center gap-3">
            <QrCode className="text-green-600" />
            {dict.qr.title}
          </h2>
          <p className="text-stone-500 font-medium">{dict.qr.subtitle}</p>
        </div>
      </div>

      {/* Pořadatelská čtečka vstupenek (check-in + anti-fraud) */}
      <CheckInScanner lang={lang} readOnly={readOnly} />

      <QrDesigner onToast={(m, t) => showToast(m, t)} />
    </div>
  );
}
