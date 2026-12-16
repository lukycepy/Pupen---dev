'use client';

import React, { useEffect, useState } from 'react';
import { track } from '@/lib/track-client';

type Variant = { label: string; href: string };

/** A/B test tlačítka na homepage (DEV-034): varianta se losuje při každém zobrazení, nic se neukládá. */
export default function ExperimentCta({ a, b }: { a: Variant; b: Variant }) {
  const [variant, setVariant] = useState<'a' | 'b' | null>(null);
  useEffect(() => {
    const picked = Math.random() < 0.5 ? 'a' : 'b';
    // Losuje se až v prohlížeči, ať se server a klient neliší; měření se zapíná o tik později.
    const timer = setTimeout(() => {
      setVariant(picked);
      track(`cta_view_${picked}`);
    }, 0);
    return () => clearTimeout(timer);
  }, []);
  if (!variant) return null;
  const v = variant === 'a' ? a : b;
  return (
    <a href={v.href} onClick={() => track(`cta_click_${variant}`)} className="mb-6 inline-block rounded-xl border-2 border-black px-8 py-3 font-bold text-black hover:border-green-600 focus-visible:ring-2 focus-visible:ring-green-500 dark:border-white dark:text-white">
      {v.label}
    </a>
  );
}
