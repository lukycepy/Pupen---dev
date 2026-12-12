'use client';

import React, { useState, useEffect } from 'react';
import { X, ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { richTextToClientHtml } from '@/lib/richtext-client';

const BANNER_CACHE_KEY = 'pupen_active_banner_v1';
const BANNER_TTL_MS = 60_000;
const DISMISSED_KEY = 'pupen_dismissed_banners_v1';
const TYPE_CLASS: Record<string, string> = { info: 'bg-green-600', warning: 'bg-amber-500', urgent: 'bg-red-600' };

/** Zavřené bannery se pamatují podle ID (nový banner se tedy zobrazí znovu). */
function readDismissed(): string[] {
  try {
    const raw = window.localStorage.getItem(DISMISSED_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.map(String).slice(-50) : [];
  } catch {
    return [];
  }
}

function writeDismissed(id: string) {
  try {
    const next = Array.from(new Set([...readDismissed(), id])).slice(-50);
    window.localStorage.setItem(DISMISSED_KEY, JSON.stringify(next));
  } catch {}
}

function readBannerCache() {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(BANNER_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { expiresAt?: unknown; banner?: unknown };
    const expiresAt = Number(parsed?.expiresAt || 0);
    if (!expiresAt || Date.now() >= expiresAt) return null;
    return parsed?.banner || null;
  } catch {
    return null;
  }
}

function writeBannerCache(banner: unknown) {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(
      BANNER_CACHE_KEY,
      JSON.stringify({ banner, expiresAt: Date.now() + BANNER_TTL_MS }),
    );
  } catch {}
}

export default function Banner({ lang, dict }: { lang: string, dict: any }) {
  const [banner, setBannerState] = useState<any>(null);
  const [isVisible, setIsVisible] = useState(true);
  const pathname = usePathname();

  useEffect(() => {
    async function loadBanner() {
      const dismissed = new Set(readDismissed());
      const setBanner = (b: any) => {
        if (b?.id && dismissed.has(String(b.id))) return;
        setBannerState(b);
      };
      const cached = readBannerCache();
      if (cached) {
        setBanner(cached);
        return;
      }

      const res = await fetch('/api/banner/active');
      const json = await res.json().catch(() => ({}));
      if (json?.banner) {
        setBanner(json.banner);
        writeBannerCache(json.banner);
      } else {
        writeBannerCache(null);
      }
    }
    loadBanner();
  }, []);

  // Hide banner in admin and member portal
  const isAppSection = pathname?.includes('/admin') || pathname?.includes('/clen');
  if (isAppSection) return null;

  if (!banner || !isVisible) return null;

  const text = lang === 'en' ? (banner.text_en || banner.text) : banner.text;
  const html = richTextToClientHtml(String(text || ''));
  const linkText = lang === 'en' 
    ? (banner.link_text_en || dict?.moreInfo || 'More info') 
    : (banner.link_text || dict?.moreInfo || 'Více info');

  return (
    <div
      role={banner.banner_type === 'urgent' ? 'alert' : 'status'}
      className={`${TYPE_CLASS[String(banner.banner_type || '')] || banner.bg_color || 'bg-green-600'} text-white py-2.5 px-6 relative animate-in slide-in-from-top duration-700 z-[10002] shadow-inner`}>
      <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-center gap-3 sm:gap-6 text-xs sm:text-sm font-bold tracking-tight">
        <div 
          className="text-center font-bold banner-rich-text"
          dangerouslySetInnerHTML={{ __html: html }}
        />
        {banner.link_url && (
          <Link href={banner.link_url} className="bg-white text-stone-900 hover:bg-stone-100 px-4 py-1.5 rounded-full flex items-center gap-2 transition-all duration-300 text-[10px] font-black group shadow-lg shadow-black/10 shrink-0">
            {linkText} <ArrowRight size={12} className="group-hover:translate-x-1 transition-transform" />
          </Link>
        )}
      </div>
      <button 
        onClick={() => {
          if (banner?.id) writeDismissed(String(banner.id));
          setIsVisible(false);
        }}
        aria-label={lang === 'en' ? 'Close banner' : 'Zavřít oznámení'}
        className="absolute right-4 top-1/2 -translate-y-1/2 p-1.5 hover:bg-white/20 rounded-full transition-colors"
        title="Zavřít"
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}
