'use client';

import { Printer } from 'lucide-react';
import { primaryButtonClass } from '@/app/components/ui/formStyles';

export default function PrintButton({ label }: { label: string }) {
  return (
    <button type="button" onClick={() => window.print()} className={primaryButtonClass}>
      <Printer size={16} aria-hidden="true" />
      {label}
    </button>
  );
}
