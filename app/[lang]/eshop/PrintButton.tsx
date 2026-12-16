'use client';

import React from 'react';
import { smallButtonClass } from '@/app/components/ui/formStyles';

export default function PrintButton({ label }: { label: string }) {
  return (
    <button type="button" className={`${smallButtonClass} print:hidden`} onClick={() => window.print()}>
      {label}
    </button>
  );
}
