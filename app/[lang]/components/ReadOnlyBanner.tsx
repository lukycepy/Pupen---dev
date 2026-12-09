'use client';

import { usePathname } from 'next/navigation';
import { ShieldAlert } from 'lucide-react';
import { useReadOnlyStatus } from '@/lib/security/use-read-only-status';

type ReadOnlyDict = {
  bannerTitle?: string;
  bannerBody?: string;
  until?: string;
};

/**
 * Výrazný veřejný banner krizového Read-Only režimu. V administraci se nezobrazuje
 * (tam je indikátor v AdminShell).
 */
export default function ReadOnlyBanner({ lang, dict }: { lang: string; dict?: ReadOnlyDict | null }) {
  const pathname = usePathname() || '';
  const isAdmin = /^\/(cs|en)\/admin(\/|$)/.test(pathname);
  const { status } = useReadOnlyStatus(!isAdmin);

  if (isAdmin || !status?.active) return null;

  const isEn = lang === 'en';
  const reason = (isEn ? status.reason_en || status.reason_cs : status.reason_cs || status.reason_en) || null;
  const until = status.auto_disable_at ? new Date(status.auto_disable_at).toLocaleString(isEn ? 'en-GB' : 'cs-CZ') : null;

  return (
    <div role="alert" aria-live="polite" className="relative z-[60] w-full bg-red-600 text-white border-b-4 border-red-800 shadow-lg">
      <div className="max-w-7xl mx-auto px-4 py-3 flex items-start gap-3">
        <ShieldAlert size={22} className="shrink-0 mt-0.5" aria-hidden="true" />
        <div className="min-w-0 text-sm">
          <div className="font-black uppercase tracking-wide">
            {dict?.bannerTitle || (isEn ? 'The site is temporarily in read-only mode' : 'Web je dočasně v režimu jen pro čtení')}
          </div>
          <div className="font-medium text-white/90">{reason || dict?.bannerBody}</div>
          {until ? (
            <div className="mt-1 text-xs font-bold text-white/80">
              {dict?.until || (isEn ? 'Expected to resume:' : 'Předpokládané obnovení:')} {until}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
