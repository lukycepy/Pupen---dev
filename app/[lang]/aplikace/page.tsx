import React from 'react';
import type { Metadata } from 'next';
import AppPanel from './AppPanel';
import { getDictionary } from '@/lib/get-dictionary';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  return { title: (await getDictionary((await params).lang)).analyticsPage.app.title };
}

/**
 * Instalace PWA, uložené vstupenky a upozornění. Slouží i jako offline stránka, proto nečte databázi
 * a není podmíněná viditelností modulu (bez modulu se service worker vůbec nezaregistruje).
 */
export default async function AppPage({ params }: { params: Promise<{ lang: string }> }) {
  const t = (await getDictionary((await params).lang)).analyticsPage.app;
  return (
    <div className="workspace mx-auto max-w-2xl space-y-6 px-4 py-10 text-black dark:text-white">
      <h1 className="border-b-2 border-black pb-5 text-3xl font-extrabold tracking-tight dark:border-white">{t.title}</h1>
      <p className="text-sm font-medium">{t.install}</p>
      <AppPanel />
    </div>
  );
}
