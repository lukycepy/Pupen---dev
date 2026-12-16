'use client';

import { Printer } from 'lucide-react';
import { primaryButtonClass } from '@/app/components/ui/formStyles';

export default function PrintButton({ label }: { label: string }) {
  return (
    <button type="button" className={`${primaryButtonClass} print:hidden`} onClick={() => window.print()}>
      <Printer size={16} aria-hidden="true" />
      {label}
    </button>
  );
}
