import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { Link2Off, Clock } from 'lucide-react';
import { findShortLinkBySlug, isShortLinkExpired, normalizeSlug, registerShortLinkClick } from '@/lib/links/shortlinks';
import LinkPasswordForm from './LinkPasswordForm';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export const metadata: Metadata = {
  title: 'Pupen – odkaz',
  robots: { index: false, follow: false },
};

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-white dark:bg-black flex items-center justify-center p-6">
      <div className="bg-white dark:bg-black border-2 border-black dark:border-white rounded-[3rem] p-10 w-full max-w-lg space-y-5 text-center">
        {children}
      </div>
    </main>
  );
}

function StatusCard({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) {
  return (
    <Shell>
      <div className="mx-auto h-14 w-14 rounded-2xl border-2 border-green-600 bg-green-50 text-green-700 flex items-center justify-center">{icon}</div>
      <h1 className="text-2xl font-black text-black dark:text-white">{title}</h1>
      <p className="text-stone-500 font-medium">{text}</p>
      <Link href="/" className="inline-block rounded-2xl bg-green-600 px-6 py-3 font-black text-white hover:bg-green-700 transition">
        pupen.org
      </Link>
    </Shell>
  );
}

/** Veřejný redirect pupen.org/link/[slug] (volitelná expirace a heslo, statistiky prokliků). */
export default async function ShortLinkPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug: rawSlug } = await params;
  const slug = normalizeSlug(decodeURIComponent(String(rawSlug || '')));
  const link = await findShortLinkBySlug(slug);

  if (!link || !link.is_active) {
    return (
      <StatusCard
        icon={<Link2Off size={26} />}
        title="Odkaz neexistuje"
        text="Tento zkrácený odkaz neexistuje nebo byl vypnut. / This short link does not exist."
      />
    );
  }

  if (isShortLinkExpired(link)) {
    return (
      <StatusCard icon={<Clock size={26} />} title="Platnost odkazu vypršela" text="Tento odkaz už není platný. / This link has expired." />
    );
  }

  if (link.password_hash) {
    return (
      <Shell>
        <LinkPasswordForm slug={link.slug} title={link.title} />
      </Shell>
    );
  }

  const h = await headers();
  await registerShortLinkClick(link.id, h.get('user-agent'));
  redirect(link.target_url);
}
