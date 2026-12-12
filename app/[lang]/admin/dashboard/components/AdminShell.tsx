'use client';

import React, { useEffect, useMemo, useState } from 'react';
import NotificationBell from '@/app/components/NotificationBell';
import Link from 'next/link';
import { Search, ChevronRight, ShieldCheck, SlidersHorizontal, LogOut, ShieldAlert } from 'lucide-react';
import { useReadOnlyStatus } from '@/lib/security/use-read-only-status';
import AdminSidebar from './AdminSidebar';
import AppShell from '@/app/[lang]/components/appshell/AppShell';
import AppLanguageSwitch from '@/app/[lang]/components/appshell/AppLanguageSwitch';
import AppThemeToggle from '@/app/[lang]/components/appshell/AppThemeToggle';
import AppUserMenu from '@/app/[lang]/components/appshell/AppUserMenu';
import ImpersonationDialog from '@/app/[lang]/components/appshell/ImpersonationDialog';
import type { AppTheme } from '@/app/[lang]/components/appshell/theme';
import { useAppTheme } from '@/app/[lang]/components/appshell/useAppTheme';
import type { ImpersonationState } from '@/lib/impersonation-client';
import { clearImpersonationState, isImpersonatingAs, readImpersonationState } from '@/lib/impersonation-client';
import { supabase } from '@/lib/supabase';

export default function AdminShell({
  lang,
  title,
  subtitle,
  userProfile,
  dict,
  permissions,
  activeTab,
  hiddenTabs,
  pinnedTabs,
  onTabChange,
  onOpenCommandPalette,
  onOpenProfile,
  onOpenTabPersonalization,
  onLogout,
  children,
}: {
  lang: string;
  title: string;
  subtitle?: string;
  userProfile: any;
  dict: any;
  permissions: any;
  activeTab: string;
  hiddenTabs?: string[];
  pinnedTabs?: string[];
  onTabChange: (tab: string) => void;
  onOpenCommandPalette: () => void;
  onOpenProfile: () => void;
  onOpenTabPersonalization?: () => void;
  onLogout: () => void;
  children: React.ReactNode;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [desktopCollapsed, setDesktopCollapsed] = useState(false);
  const [impersonationOpen, setImpersonationOpen] = useState(false);
  const [impersonationState, setImpersonationState] = useState<ImpersonationState | null>(null);
  const storageKey = useMemo(() => 'pupen_admin_shell_desktop_collapsed_v1', []);
  const { status: readOnlyStatus } = useReadOnlyStatus();
  const readOnlyDict = (dict?.readOnlyMode || {}) as Record<string, string | undefined>;
  const readOnlyReason = readOnlyStatus?.active
    ? (lang === 'en' ? readOnlyStatus.reason_en || readOnlyStatus.reason_cs : readOnlyStatus.reason_cs || readOnlyStatus.reason_en) || ''
    : '';

  const initialTheme = (userProfile?.ui_prefs && typeof userProfile.ui_prefs === 'object' ? userProfile.ui_prefs.theme : null) as any;
  const { theme, resolvedTheme, setTheme } = useAppTheme(initialTheme);

  const persistTheme = async (next: AppTheme) => {
    const id = String(userProfile?.id || '').trim();
    if (!id) return;
    const ui = userProfile?.ui_prefs && typeof userProfile.ui_prefs === 'object' ? userProfile.ui_prefs : {};
    const nextUi = { ...ui, theme: next === 'dark' ? 'dark' : 'light' };
    await supabase.from('profiles').update({ ui_prefs: nextUi }).eq('id', id);
  };

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw === '1') setDesktopCollapsed(true);
    } catch {}
  }, [storageKey]);

  const toggleDesktopCollapsed = () => {
    setDesktopCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(storageKey, next ? '1' : '0');
      } catch {}
      return next;
    });
  };

  const sidebarWidth = desktopCollapsed ? 72 : 260;
  const currentEmail = String(userProfile?.email || '').trim().toLowerCase();
  const canImpersonate = currentEmail === 'cepelak@pupen.org' && !!userProfile?.can_manage_admins;

  useEffect(() => {
    const state = readImpersonationState();
    if (!state) {
      setImpersonationState(null);
      return;
    }
    if (currentEmail && currentEmail === state.originalEmail) {
      clearImpersonationState();
      setImpersonationState(null);
      return;
    }
    setImpersonationState(state);
  }, [currentEmail]);

  const stopImpersonation = () => {
    const state = readImpersonationState();
    if (!state?.restoreUrl) return;
    window.location.assign(state.restoreUrl);
  };

  return (
    <div style={{ ['--app-sidebar-w' as any]: `${sidebarWidth}px` }}>
      <AdminSidebar
        lang={lang}
        dict={dict}
        activeTab={activeTab}
        onTabChange={onTabChange}
        userProfile={userProfile}
        permissions={permissions}
        onLogout={onLogout}
        hiddenTabs={hiddenTabs}
        pinnedTabs={pinnedTabs}
        mobileOpen={mobileOpen}
        onMobileOpenChange={setMobileOpen}
        desktopCollapsed={desktopCollapsed}
        onToggleDesktopCollapsed={toggleDesktopCollapsed}
      />

      <AppShell
        title={title}
        subtitle={subtitle}
        sidebar={null}
        onOpenMobileNav={() => setMobileOpen(true)}
        headerRight={
          <>
            {readOnlyStatus?.active ? (
              <button
                type="button"
                onClick={() => (permissions?.can_manage_admins ? onTabChange('god_mode') : undefined)}
                title={readOnlyReason || readOnlyDict.adminStrip || 'Read-only'}
                className="inline-flex items-center gap-2 rounded-2xl border-2 border-red-600 bg-red-600 px-3 py-2 text-[10px] font-black uppercase tracking-widest text-white animate-pulse"
              >
                <ShieldAlert size={16} />
                <span className="hidden sm:inline">{readOnlyDict.adminBadge || 'READ-ONLY'}</span>
              </button>
            ) : null}
            <button
              type="button"
              onClick={onOpenCommandPalette}
              className="inline-flex items-center gap-2 rounded-2xl border-2 border-black bg-white px-3 py-2 font-bold text-black transition hover:border-green-600 hover:bg-green-50 hover:text-green-600 dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500 dark:hover:bg-green-950 dark:hover:text-green-500"
            >
              <Search size={16} className="text-current" />
              <span className="hidden sm:inline">{dict.common.search}</span>
              <span className="hidden text-[10px] font-black uppercase tracking-widest text-black/50 dark:text-white/50 md:inline">Ctrl K</span>
            </button>
            <NotificationBell lang={lang} />
            {onOpenTabPersonalization ? (
              <button
                type="button"
                onClick={onOpenTabPersonalization}
                className="flex h-10 w-10 items-center justify-center rounded-2xl border-2 border-black bg-white text-black transition hover:border-green-600 hover:bg-green-50 hover:text-green-600 dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500 dark:hover:bg-green-950 dark:hover:text-green-500"
                aria-label={dict.common.customize}
                title={dict.common.customize}
              >
                <SlidersHorizontal size={16} />
              </button>
            ) : null}
            <AppLanguageSwitch lang={lang} hash={activeTab || null} />
            <AppThemeToggle
              theme={theme}
              resolvedTheme={resolvedTheme}
              labels={{
                title: dict.common.theme,
                light: dict.common.themeLight,
                dark: dict.common.themeDark,
              }}
              onChange={async (next) => {
                setTheme(next);
                await persistTheme(next);
              }}
            />
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-2 rounded-2xl border-2 border-red-600 bg-white px-3 py-2 font-bold text-red-700 transition hover:bg-red-50 dark:border-red-500 dark:bg-black dark:text-red-400 dark:hover:bg-red-950/40"
              aria-label={dict.common.logout}
              title={dict.common.logout}
            >
              <LogOut size={16} />
              <span className="hidden lg:inline">{dict.common.logout}</span>
            </button>
            <AppUserMenu
              profile={userProfile}
              onOpenProfile={onOpenProfile}
              onOpenCustomize={onOpenTabPersonalization}
              onOpenImpersonation={canImpersonate ? () => setImpersonationOpen(true) : undefined}
              onStopImpersonation={isImpersonatingAs(currentEmail, impersonationState) ? stopImpersonation : undefined}
              onLogout={onLogout}
              impersonation={isImpersonatingAs(currentEmail, impersonationState) ? impersonationState : null}
              labels={{
                profile: dict.common.profile,
                customize: dict.common.customize,
                impersonate: lang === 'cs' ? 'Přihlásit se jako' : 'Sign in as',
                stopImpersonation: lang === 'cs' ? 'Vrátit se na Váš účet' : 'Return to your account',
                impersonatingAs: lang === 'cs' ? 'Převzatá identita' : 'Impersonating',
                logout: dict.common.logout,
              }}
            />
          </>
        }
      >
        <div className="flex items-center gap-2 text-[11px] font-medium text-stone-500 dark:text-stone-400 mb-4">
          <Link href={`/${lang}`} className="inline-flex items-center gap-2 hover:text-stone-700 dark:hover:text-stone-200">
            <span className="inline-flex items-center justify-center w-6 h-6 rounded-xl bg-green-50 dark:bg-green-950/40 border border-green-100 dark:border-green-900 text-green-700 dark:text-green-400">
              <ShieldCheck size={14} />
            </span>
            <span>{dict.common.web}</span>
          </Link>
          <ChevronRight size={14} className="text-stone-300 dark:text-stone-600" />
          <span className="truncate">{dict.admin.title}</span>
          <ChevronRight size={14} className="text-stone-300 dark:text-stone-600" />
          <span className="truncate text-stone-700 dark:text-stone-200">{title}</span>
        </div>
        {readOnlyStatus?.active ? (
          <div role="alert" className="mb-6 flex items-start gap-3 rounded-2xl border-2 border-red-600 bg-red-50 px-4 py-3 text-sm font-bold text-red-800 dark:bg-red-950/40 dark:text-red-300">
            <ShieldAlert size={18} className="mt-0.5 shrink-0" />
            <div className="min-w-0">
              <div>{readOnlyDict.adminStrip || 'Read-only mode is active.'}</div>
              {readOnlyReason ? <div className="mt-1 font-medium text-red-700 dark:text-red-300/80">{readOnlyReason}</div> : null}
            </div>
          </div>
        ) : null}
        {children}
      </AppShell>
      <ImpersonationDialog
        open={impersonationOpen}
        onClose={() => setImpersonationOpen(false)}
        lang={lang === 'en' ? 'en' : 'cs'}
        currentEmail={currentEmail}
      />
    </div>
  );
}
