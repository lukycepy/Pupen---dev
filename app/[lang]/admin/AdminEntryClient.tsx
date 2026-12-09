'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ShieldCheck, Lock, LogOut } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import InlinePulse from '@/app/components/InlinePulse';

export default function AdminEntryClient({ lang }: { lang: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<'guest' | 'admin' | 'member' | 'forbidden'>('guest');

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const session = data.session;
        if (!session) {
          if (mounted) {
            setStatus('guest');
            setLoading(false);
          }
          return;
        }

        const token = session.access_token;
        const profRes = await fetch('/api/auth/me-profile', { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
        const profJson = await profRes.json().catch(() => ({}));
        const prof = profRes.ok ? profJson?.profile : null;
        const isAdmin = !!(prof?.has_admin_access || prof?.is_admin || prof?.can_manage_admins);
        const isMember = !!(
          prof?.has_member_access ||
          prof?.is_member ||
          prof?.is_admin ||
          prof?.can_manage_admins ||
          prof?.can_view_member_portal ||
          prof?.can_edit_member_portal
        );

        if (isAdmin) {
          router.replace(`/${lang}/admin/dashboard`);
          return;
        }
        if (isMember) {
          router.replace(`/${lang}/clen`);
          return;
        }

        if (mounted) {
          setStatus('forbidden');
          setLoading(false);
        }
      } catch {
        if (mounted) {
          setStatus('guest');
          setLoading(false);
        }
      }
    })();

    return () => {
      mounted = false;
    };
  }, [lang, router]);

  const logout = async () => {
    await supabase.auth.signOut();
    router.replace(`/${lang}/login`);
  };

  return (
    <>
      <style jsx global>{`
        [data-pupen-banner],
        [data-pupen-navbar],
        [data-pupen-footer],
        [data-pupen-cookie],
        [data-pupen-faq] {
          display: none !important;
        }
      `}</style>
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-b from-stone-50 to-stone-100/40 p-6 admin-scope">
        <div className="bg-white p-8 sm:p-10 rounded-[2rem] shadow-xl w-full max-w-md text-center border border-stone-100">
        <div className="flex justify-center mb-7">
          <div className="w-14 h-14 rounded-[1.25rem] border border-green-100 bg-green-50 flex items-center justify-center">
            <ShieldCheck className="w-7 h-7 text-green-700" />
          </div>
        </div>

        <div className="text-[10px] font-black uppercase tracking-[0.22em] text-stone-400">Administrace</div>
        <h1 className="text-2xl font-black text-stone-900 mb-2 tracking-tight">Pupen</h1>
        <p className="text-stone-500 mb-8 font-medium">Správa obsahu a nastavení portálu.</p>

        {loading ? (
          <div className="flex items-center justify-center py-10">
            <InlinePulse className="bg-stone-200" size={18} />
          </div>
        ) : status === 'forbidden' ? (
          <div className="space-y-4">
            <div className="p-4 bg-stone-50 rounded-2xl border border-stone-100 text-left">
              <div className="text-[10px] font-black uppercase tracking-[0.22em] text-stone-400">Nemáte oprávnění</div>
              <div className="text-stone-700 font-bold mt-2">Váš účet nemá přístup do administrace.</div>
            </div>
            <button
              type="button"
              onClick={logout}
              className="w-full bg-stone-900 text-white py-3.5 rounded-2xl font-black uppercase tracking-[0.22em] text-xs hover:bg-stone-800 transition shadow-sm flex items-center justify-center gap-2"
            >
              <LogOut size={18} /> Odhlásit se
            </button>
            <Link href={`/${lang}`} className="block w-full text-stone-500 font-bold hover:text-stone-700 transition text-sm py-2">
              Zpět na web
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            <Link
              href={`/${lang}/login`}
              className="w-full bg-green-600 text-white py-3.5 rounded-2xl font-black uppercase tracking-[0.22em] text-xs hover:bg-green-700 transition shadow-sm flex items-center justify-center gap-2"
            >
              <Lock size={18} /> Přihlásit se
            </Link>
            <Link href={`/${lang}`} className="block w-full text-stone-500 font-bold hover:text-stone-700 transition text-sm py-2">
              Zpět na web
            </Link>
          </div>
        )}
        </div>
      </div>
    </>
  );
}
