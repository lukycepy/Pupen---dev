'use client';

import React, { useMemo, useState, useEffect } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { useQuery } from '@tanstack/react-query';
import { ShieldCheck, X, Loader2 } from 'lucide-react';
import dynamic from 'next/dynamic';

// Dynamic import tabs for optimization with proper props typing
const EventsTab = dynamic<any>(() => import('./components/EventsTab'), { loading: () => <SkeletonTabContent /> });
const NewsTab = dynamic<any>(() => import('./components/NewsTab'), { loading: () => <SkeletonTabContent /> });
const UsersTab = dynamic<any>(() => import('./components/UsersTab'), { loading: () => <SkeletonTabContent /> });
const RolesTab = dynamic<any>(() => import('./components/RolesTab'), { loading: () => <SkeletonTabContent /> });
const MessagesTab = dynamic<any>(() => import('./components/MessagesTab'), { loading: () => <SkeletonTabContent /> });
const FAQTab = dynamic<any>(() => import('./components/FAQTab'), { loading: () => <SkeletonTabContent /> });
const PartnersTab = dynamic<any>(() => import('./components/PartnersTab'), { loading: () => <SkeletonTabContent /> });
const ApplicationsTab = dynamic<any>(() => import('./components/ApplicationsTab'), { loading: () => <SkeletonTabContent /> });
const BannersTab = dynamic<any>(() => import('./components/BannersTab'), { loading: () => <SkeletonTabContent /> });
const LogsTab = dynamic<any>(() => import('./components/LogsTab'), { loading: () => <SkeletonTabContent /> });
const AnalyticsTab = dynamic<any>(() => import('./components/AnalyticsTab'), { loading: () => <SkeletonTabContent /> });
const ReportsTab = dynamic<any>(() => import('./components/ReportsTab'), { loading: () => <SkeletonTabContent /> });
const BlogTab = dynamic<any>(() => import('./components/BlogTab'), { loading: () => <SkeletonTabContent /> });
const ReviewsTab = dynamic<any>(() => import('./components/ReviewsTab'), { loading: () => <SkeletonTabContent /> });
const AssetsTab = dynamic<any>(() => import('./components/AssetsTab'), { loading: () => <SkeletonTabContent /> });
const BudgetTab = dynamic<any>(() => import('./components/BudgetTab'), { loading: () => <SkeletonTabContent /> });
const MeetingsTab = dynamic<any>(() => import('./components/MeetingsTab'), { loading: () => <SkeletonTabContent /> });
const GovernanceTab = dynamic<any>(() => import('./components/GovernanceTab'), { loading: () => <SkeletonTabContent /> });
const DocumentsTab = dynamic<any>(() => import('./components/DocumentsTab'), { loading: () => <SkeletonTabContent /> });
const QuizzesTab = dynamic<any>(() => import('./components/QuizzesTab'), { loading: () => <SkeletonTabContent /> });
const PollsTab = dynamic<any>(() => import('./components/PollsTab'), { loading: () => <SkeletonTabContent /> });
const BankSyncTab = dynamic<any>(() => import('./components/BankSyncTab'), { loading: () => <SkeletonTabContent /> });
const VotingTab = dynamic<any>(() => import('./components/VotingTab'), { loading: () => <SkeletonTabContent /> });
const GamificationTab = dynamic<any>(() => import('./components/GamificationTab'), { loading: () => <SkeletonTabContent /> });
const SkillMatrixTab = dynamic<any>(() => import('./components/SkillMatrixTab'), { loading: () => <SkeletonTabContent /> });
const InventoryTab = dynamic<any>(() => import('./components/InventoryTab'), { loading: () => <SkeletonTabContent /> });
const ArchiveDocsTab = dynamic<any>(() => import('./components/ArchiveDocsTab'), { loading: () => <SkeletonTabContent /> });
const EventLiveTab = dynamic<any>(() => import('./components/EventLiveTab'), { loading: () => <SkeletonTabContent /> });
const BallTab = dynamic<any>(() => import('./components/BallTab'), { loading: () => <SkeletonTabContent /> });
const MentoringTab = dynamic<any>(() => import('./components/MentoringTab'), { loading: () => <SkeletonTabContent /> });
const PrTab = dynamic<any>(() => import('./components/PrTab'), { loading: () => <SkeletonTabContent /> });
const EditorialCalendarTab = dynamic<any>(() => import('./components/EditorialCalendarTab'), { loading: () => <SkeletonTabContent /> });
const CanteenTab = dynamic<any>(() => import('./components/CanteenTab'), { loading: () => <SkeletonTabContent /> });
const TutoringTab = dynamic<any>(() => import('./components/TutoringTab'), { loading: () => <SkeletonTabContent /> });
const WikiTab = dynamic<any>(() => import('./components/WikiTab'), { loading: () => <SkeletonTabContent /> });
const GdprTab = dynamic<any>(() => import('./components/GdprTab'), { loading: () => <SkeletonTabContent /> });
const ShiftsTab = dynamic<any>(() => import('./components/ShiftsTab'), { loading: () => <SkeletonTabContent /> });
const MerchTab = dynamic<any>(() => import('./components/MerchTab'), { loading: () => <SkeletonTabContent /> });
const RoadmapTab = dynamic<any>(() => import('./components/RoadmapTab'), { loading: () => <SkeletonTabContent /> });
const JobsTab = dynamic<any>(() => import('./components/JobsTab'), { loading: () => <SkeletonTabContent /> });
const ScheduleTab = dynamic<any>(() => import('./components/ScheduleTab'), { loading: () => <SkeletonTabContent /> });
const GuideTab = dynamic<any>(() => import('./components/GuideTab'), { loading: () => <SkeletonTabContent /> });
const OpeningHoursTab = dynamic<any>(() => import('./components/OpeningHoursTab'), { loading: () => <SkeletonTabContent /> });
const FeedbackTab = dynamic<any>(() => import('./components/FeedbackTab'), { loading: () => <SkeletonTabContent /> });
const HuntsTab = dynamic<any>(() => import('./components/HuntsTab'), { loading: () => <SkeletonTabContent /> });
const DiscountsTab = dynamic<any>(() => import('./components/DiscountsTab'), { loading: () => <SkeletonTabContent /> });
const QRTab = dynamic<any>(() => import('./components/QRTab'), { loading: () => <SkeletonTabContent /> });
const TicketsTab = dynamic<any>(() => import('./components/TicketsTab'), { loading: () => <SkeletonTabContent /> });
const GalleryTab = dynamic<any>(() => import('./components/GalleryTab'), { loading: () => <SkeletonTabContent /> });
const BooksTab = dynamic<any>(() => import('./components/BooksTab'), { loading: () => <SkeletonTabContent /> });
const ArchiveTab = dynamic<any>(() => import('./components/ArchiveTab'), { loading: () => <SkeletonTabContent /> });
const MapTab = dynamic<any>(() => import('./components/MapTab'), { loading: () => <SkeletonTabContent /> });
const EmailSettingsTab = dynamic<any>(() => import('./components/EmailSettingsTab'), { loading: () => <SkeletonTabContent /> });
const EmailTemplatesTab = dynamic<any>(() => import('./components/EmailTemplatesTab'), { loading: () => <SkeletonTabContent /> });
const PaymentSettingsTab = dynamic<any>(() => import('./components/PaymentSettingsTab'), { loading: () => <SkeletonTabContent /> });
const NewsletterTab = dynamic<any>(() => import('./components/NewsletterTab'), { loading: () => <SkeletonTabContent /> });
const QueueTab = dynamic<any>(() => import('./components/QueueTab'), { loading: () => <SkeletonTabContent /> });
const ContentLibraryTab = dynamic<any>(() => import('./components/ContentLibraryTab'), { loading: () => <SkeletonTabContent /> });
const InvoicesTab = dynamic<any>(() => import('./components/InvoicesTab'), { loading: () => <SkeletonTabContent /> });
const BillingTab = dynamic<any>(() => import('./components/BillingTab'), { loading: () => <SkeletonTabContent /> });
const OgPreviewTab = dynamic<any>(() => import('./components/OgPreviewTab'), { loading: () => <SkeletonTabContent /> });
const ModerationTab = dynamic<any>(() => import('./components/ModerationTab'), { loading: () => <SkeletonTabContent /> });
const ProjectsTab = dynamic<any>(() => import('./components/ProjectsTab'), { loading: () => <SkeletonTabContent /> });
const BoardTab = dynamic<any>(() => import('./components/BoardTab'), { loading: () => <SkeletonTabContent /> });
const AutomationTab = dynamic<any>(() => import('./components/AutomationTab'), { loading: () => <SkeletonTabContent /> });
const RefundsTab = dynamic<any>(() => import('./components/RefundsTab'), { loading: () => <SkeletonTabContent /> });
const TicketSecurityTab = dynamic<any>(() => import('./components/TicketSecurityTab'), { loading: () => <SkeletonTabContent /> });
const PromoRulesTab = dynamic<any>(() => import('./components/PromoRulesTab'), { loading: () => <SkeletonTabContent /> });
const SiteConfigTab = dynamic<any>(() => import('./components/SiteConfigTab'), { loading: () => <SkeletonTabContent /> });
const DbHealthTab = dynamic<any>(() => import('./components/DbHealthTab'), { loading: () => <SkeletonTabContent /> });
const LostFoundTab = dynamic<any>(() => import('./components/LostFoundTab'), { loading: () => <SkeletonTabContent /> });
const SosTab = dynamic<any>(() => import('./components/SosTab'), { loading: () => <SkeletonTabContent /> });
const BrokenLinksTab = dynamic<any>(() => import('./components/BrokenLinksTab'), { loading: () => <SkeletonTabContent /> });
const GodModeTab = dynamic<any>(() => import('./components/GodModeTab'), { loading: () => <SkeletonTabContent /> });
const BadgesTab = dynamic<any>(() => import('./components/BadgesTab'), { loading: () => <SkeletonTabContent /> });
const WebhooksTab = dynamic<any>(() => import('./components/WebhooksTab'), { loading: () => <SkeletonTabContent /> });
const PlatformTab = dynamic<any>(() => import('./components/PlatformTab'), { loading: () => <SkeletonTabContent /> });
const TrustBoxTab = dynamic<any>(() => import('./components/TrustBoxTab'), { loading: () => <SkeletonTabContent /> });
const AnonTrustBoxTab = dynamic<any>(() => import('./components/AnonTrustBoxTab'), { loading: () => <SkeletonTabContent /> });
const SecurityPolicyTab = dynamic<any>(() => import('./components/SecurityPolicyTab'), { loading: () => <SkeletonTabContent /> });
const TrashTab = dynamic<any>(() => import('./components/TrashTab'), { loading: () => <SkeletonTabContent /> });
const PdfBrandingTab = dynamic<any>(() => import('./components/PdfBrandingTab'), { loading: () => <SkeletonTabContent /> });
const PiAdminPanel = dynamic<any>(() => import('./components/PiAdminPanel'), { loading: () => <SkeletonTabContent /> });
const AccountSecurityTab = dynamic<any>(() => import('./components/AccountSecurityTab'), { loading: () => <SkeletonTabContent /> });
const LinkaTab = dynamic<any>(() => import('./components/LinkaTab'), { loading: () => <SkeletonTabContent /> });
const ApprovalsTab = dynamic<any>(() => import('./components/ApprovalsTab'), { loading: () => <SkeletonTabContent /> });
const LinksTab = dynamic<any>(() => import('./components/LinksTab'), { loading: () => <SkeletonTabContent /> });


import { useToast } from '@/app/context/ToastContext';
import Skeleton, { SkeletonTabContent } from '@/app/[lang]/components/Skeleton';

import AdminCommandPalette from './components/AdminCommandPalette';
import { buildAdminMenuGroups, flattenAdminTabs, findAdminMenuItem, resolveAdminTabId } from './components/adminMenu';
import AdminSubTabs from './components/ui/AdminSubTabs';
import Dialog from '@/app/components/ui/Dialog';
import AdminShell from './components/AdminShell';
import TabPersonalizationDialog from '@/app/[lang]/components/appshell/TabPersonalizationDialog';
import { useDictionary } from '@/app/context/DictionaryContext';

export default function AdminDashboard() {
  const params = useParams();
  const lang = (params?.lang as string) || 'cs';
  const router = useRouter();
  const { showToast } = useToast();
  const dict = useDictionary();

  const [activeTab, setActiveTab] = useState<string>('');
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);
  const [tabsDialogOpen, setTabsDialogOpen] = useState(false);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [editProfile, setEditProfile] = useState({ first_name: '', last_name: '' });
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [userProfile, setUserProfile] = useState<any>(null);
  const [permissions, setPermissions] = useState<any>({
    can_manage_admins: false,
    trustbox_admin: false,
    trustbox_can_view_pii: false,
    site_pages_any: false,
  });

  // Viditelnost modulů (module_settings) – záložky vypnutých modulů se v menu nezobrazují.
  const [moduleVisibility, setModuleVisibility] = useState<Record<string, string> | null>(null);
  useEffect(() => {
    let alive = true;
    fetch('/api/site-config')
      .then((r) => r.json())
      .then((j) => {
        const m = j?.config?.modules;
        if (alive && m && typeof m === 'object') setModuleVisibility(m);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  const menuPermissions = useMemo(() => ({ ...permissions, module_visibility: moduleVisibility }), [permissions, moduleVisibility]);

  const tabLabels = useMemo(() => {
    const groups = buildAdminMenuGroups(dict, menuPermissions);
    const map = new Map<string, string>();
    for (const it of flattenAdminTabs(groups)) map.set(it.id, it.label);
    map.set('content', dict.admin.tabContent);
    return map;
  }, [dict, menuPermissions]);

  const adminUiPrefs = useMemo(() => {
    const ui = userProfile?.ui_prefs;
    if (!ui || typeof ui !== 'object') return {};
    const a = (ui as any).admin;
    return a && typeof a === 'object' ? a : {};
  }, [userProfile]);

  const adminHiddenTabs = useMemo<string[]>(() => {
    const x = (adminUiPrefs as any).hiddenTabs;
    return Array.isArray(x) ? x.map((v: any) => String(v)) : [];
  }, [adminUiPrefs]);

  const adminPinnedTabs = useMemo<string[]>(() => {
    const x = (adminUiPrefs as any).pinnedTabs;
    return Array.isArray(x) ? x.map((v: any) => String(v)) : [];
  }, [adminUiPrefs]);

  const adminDefaultTabPref = useMemo(() => {
    const x = (adminUiPrefs as any).defaultTab;
    return typeof x === 'string' ? x : '';
  }, [adminUiPrefs]);

  const activeHub = useMemo(
    () => (activeTab ? findAdminMenuItem(buildAdminMenuGroups(dict, menuPermissions), String(activeTab)) : null),
    [activeTab, dict, menuPermissions],
  );

  const activeTitle = tabLabels.get(String(activeTab)) || (activeTab ? String(activeTab).replaceAll('_', ' ') : dict.admin.title);

  // Handle URL hash for tab persistence
  useEffect(() => {
    const syncFromHash = () => {
      const hash = window.location.hash.replace('#', '');
      if (hash) setActiveTab(hash);
    };
    syncFromHash();
    window.addEventListener('hashchange', syncFromHash);
    return () => window.removeEventListener('hashchange', syncFromHash);
  }, []);

  useEffect(() => {
    const groups = buildAdminMenuGroups(dict, menuPermissions);
    const hidden = new Set(adminHiddenTabs.map(String));
    // Skutečné záložky (listy + podzáložky hubů); skrytí v personalizaci platí pro celou položku sidebaru.
    const all = flattenAdminTabs(groups).filter((it) => it.visible);
    const visible = all.filter((it) => !hidden.has(it.id) && !hidden.has(it.parentId));
    const visibleIds = new Set(visible.map((it) => it.id));
    const defaultPref = adminDefaultTabPref ? resolveAdminTabId(groups, adminDefaultTabPref) : '';
    const preferred =
      (defaultPref && visibleIds.has(defaultPref) ? defaultPref : null) ||
      (visibleIds.has('content') ? 'content' : visible[0]?.id);

    const rawHash = window.location.hash.replace('#', '');
    const hash = rawHash ? resolveAdminTabId(groups, rawHash) : '';
    // Přímý odkaz na podzáložku skrytou jen v personalizaci (ne oprávněním) má fungovat.
    if (hash && !visibleIds.has(hash) && all.some((it) => it.id === hash)) {
      if (activeTab !== hash) setActiveTab(hash);
      return;
    }
    if (hash && visibleIds.has(hash)) {
      if (activeTab !== hash) setActiveTab(hash);
      return;
    }

    if (!activeTab) {
      setActiveTab(preferred || 'content');
      return;
    }

    if (!visibleIds.has(activeTab) && preferred) {
      setActiveTab(preferred);
    }
  }, [activeTab, adminDefaultTabPref, adminHiddenTabs, dict, menuPermissions]);

  useEffect(() => {
    if (userProfile) {
      setEditProfile({
        first_name: userProfile.first_name || '',
        last_name: userProfile.last_name || ''
      });
    }
  }, [userProfile]);

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    setIsSavingProfile(true);
    try {
      const { error } = await supabase
        .from('profiles')
        .update({
          first_name: editProfile.first_name,
          last_name: editProfile.last_name
        })
        .eq('id', currentUser.id);

      if (error) throw error;
      
      showToast(dict.common.profileUpdated, 'success');
      setIsProfileOpen(false);
      // Refresh session or profile data if needed
      window.location.reload(); 
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleTabChange = (rawTab: string) => {
    const tab = resolveAdminTabId(buildAdminMenuGroups(dict, menuPermissions), rawTab);
    setActiveTab(tab);
    try {
      window.history.replaceState(null, '', `#${tab}`);
    } catch {
      window.location.hash = tab;
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && key === 'k') {
        e.preventDefault();
        setIsPaletteOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Helper to check permissions
  const canView = (module: string) => permissions.can_manage_admins || permissions[`can_view_${module}`] || permissions[`can_edit_${module}`];
  const canEdit = (module: string) => permissions.can_manage_admins || permissions[`can_edit_${module}`];
  const canViewContent = canView('news') || canView('events') || canView('faq');
  const canViewFinance = canView('budget') || permissions.can_manage_admins;

  // Auth and Permissions
  useEffect(() => {
    let isMounted = true;
    const checkAuth = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        if (isMounted) router.replace(`/${lang}/admin`);
        return;
      }
      
      const user = session.user;
      if (!isMounted) return;
      setCurrentUser(user);

      // Fetch profile
      let profile: any = null;
      try {
        const token = session.access_token;
        const profRes = await fetch('/api/auth/me-profile', { headers: { Authorization: `Bearer ${token}` } });
        const profJson = await profRes.json().catch(() => ({}));
        profile = profRes.ok ? (profJson?.profile || null) : null;
      } catch {
        profile = null;
      }
      
      if (!profile && isMounted) {
        router.replace(`/${lang}/admin`);
        return;
      }

      if (profile && isMounted) {
        // CHECK IF IS ADMIN
        if (!profile.has_admin_access && !profile.is_admin && !profile.can_manage_admins) {
          // If not admin but member, redirect to member portal
          if (profile.has_member_access || profile.is_member || profile.can_view_member_portal || profile.can_edit_member_portal) {
            router.replace(`/${lang}/clen`);
          } else {
            router.replace(`/${lang}/admin`);
          }
          return;
        }

        if (profile.has_admin_access || profile.is_admin || profile.can_manage_admins) {
          try {
            const pol = await fetch('/api/auth/security-policy', { cache: 'no-store' }).then((r) => r.json()).catch(() => ({}));
            if (!pol?.requireAdmin2fa) throw new Error('skip');
            const authAny: any = supabase.auth as any;
            const aal = await authAny?.mfa?.getAuthenticatorAssuranceLevel?.();
            const current = String(aal?.data?.currentLevel || aal?.data?.current_level || '');
            if (current && current !== 'aal2') {
              router.replace(`/${lang}/login`);
              return;
            }
          } catch {}
        }

        setUserProfile(profile);
        
        const finalPerms: any = { ...profile, trustbox_admin: false, trustbox_can_view_pii: false, site_pages_any: false };
        setPermissions(finalPerms);

        try {
          const token = session.access_token;
          if (token) {
            const res = await fetch('/api/admin/trustbox-anon?me=1', { headers: { Authorization: `Bearer ${token}` } });
            const json = await res.json().catch(() => ({}));
            if (res.ok && isMounted && json?.handler) setPermissions((prev: any) => ({ ...prev, trust_box_handler: true }));
          }
        } catch {}

        try {
          const token = session.access_token;
          if (token) {
            const res = await fetch('/api/admin/site-pages/allowed', { headers: { Authorization: `Bearer ${token}` } });
            const json = await res.json().catch(() => ({}));
            if (res.ok && isMounted) {
              setPermissions((prev: any) => ({ ...prev, site_pages_any: !!json?.any || !!json?.allView || !!json?.allEdit }));
            }
          }
        } catch {}

        try {
          const token = session.access_token;
          if (token) {
            const res = await fetch('/api/admin/trustbox/me', { headers: { Authorization: `Bearer ${token}` } });
            const json = await res.json().catch(() => ({}));
            if (res.ok && isMounted) {
              setPermissions((prev: any) => ({
                ...prev,
                trustbox_admin: true,
                trustbox_can_view_pii: !!json?.canViewPii,
              }));
            }
          }
        } catch {}

        // Find first available tab - ONLY if no hash exists
        if (!window.location.hash) {
          setActiveTab('analytics');
        }
      }
    };
    checkAuth();
    return () => { isMounted = false; };
  }, [router, lang]);

  // TanStack Queries
  const { data: events = [] } = useQuery({
    queryKey: ['events'],
    enabled: ['events', 'tickets', 'gallery', 'promo_rules'].includes(String(activeTab)),
    queryFn: async () => {
      const { data } = await supabase.from('events').select('*').order('date', { ascending: true }).limit(500);
      return data || [];
    }
  });

  const { data: posts = [] } = useQuery({
    queryKey: ['posts'],
    enabled: String(activeTab) === 'gallery',
    queryFn: async () => {
      const { data } = await supabase.from('posts').select('*').order('created_at', { ascending: false }).limit(500);
      return data || [];
    }
  });

  const handleLogout = async () => {
    await supabase.auth.signOut();
    router.replace(`/${lang}/admin`);
  };

  const uploadImage = async (file: File, bucket: string, pathPrefix = '') => {
    const fileExt = file.name.split('.').pop();
    const fileName = `${Date.now()}-${Math.random().toString(36).substring(2, 11)}.${fileExt}`;
    const prefix = String(pathPrefix || '').replace(/^\/+/, '').replace(/\/+$/, '');
    const filePath = prefix ? `${prefix}/${fileName}` : `${fileName}`;

    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new Error('Unauthorized');

    const doUpload = async (bucketName: string, path: string) => {
      const form = new FormData();
      form.set('bucket', bucketName);
      form.set('path', path);
      form.set('file', file);
      const res = await fetch('/api/admin/upload', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'Upload failed');
      return String(json?.publicUrl || '');
    };

    try {
      return await doUpload(bucket, filePath);
    } catch {
      if (bucket !== 'images') {
        return await doUpload('images', `fallback/${bucket}/${filePath}`);
      }
      throw new Error('Upload failed');
    }
  };

  if (!currentUser)
    return (
      <div className="min-h-screen bg-stone-50">
        <header className="sticky top-0 z-40 border-b border-stone-100 bg-white/90 backdrop-blur supports-[backdrop-filter]:bg-white/70">
          <div className="mx-auto max-w-7xl px-4 py-3 lg:px-8">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[10px] font-black uppercase tracking-[0.22em] text-stone-400 truncate">{dict.admin.title}</div>
                <Skeleton className="h-7 w-40 rounded-xl" />
              </div>
              <div className="flex items-center gap-2">
                <Skeleton className="h-10 w-28 rounded-2xl" />
                <Skeleton className="h-10 w-10 rounded-2xl" />
              </div>
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-7xl px-4 py-6 lg:px-8">
          <div className="space-y-4">
            <Skeleton className="h-10 w-72 rounded-2xl" />
            <SkeletonTabContent />
          </div>
        </main>
      </div>
    );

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
      <AdminCommandPalette
        open={isPaletteOpen}
        onClose={() => setIsPaletteOpen(false)}
        onSelectTab={(tab) => {
          handleTabChange(tab);
          setIsPaletteOpen(false);
        }}
        dict={dict}
        permissions={menuPermissions}
      />

      <TabPersonalizationDialog
        open={tabsDialogOpen}
        onClose={() => setTabsDialogOpen(false)}
        title={dict.common.customizeTabs}
        tabs={
          buildAdminMenuGroups(dict, menuPermissions)
            .flatMap((g) => g.items.filter((it) => it.visible).map((it) => ({ id: it.id, label: it.label, group: g.title })))
            .filter((x) => !!x.id)
        }
        initial={{ defaultTab: adminDefaultTabPref || undefined, hiddenTabs: adminHiddenTabs, pinnedTabs: adminPinnedTabs }}
        onSave={async (prefs) => {
          const id = String(userProfile?.id || '').trim();
          if (!id) return;
          const ui = userProfile?.ui_prefs && typeof userProfile.ui_prefs === 'object' ? userProfile.ui_prefs : {};
          const nextUi = {
            ...ui,
            admin: {
              ...(ui as any)?.admin,
              defaultTab: prefs.defaultTab || undefined,
              hiddenTabs: Array.isArray(prefs.hiddenTabs) ? prefs.hiddenTabs : [],
              pinnedTabs: Array.isArray(prefs.pinnedTabs) ? prefs.pinnedTabs : [],
            },
          };
          await supabase.from('profiles').update({ ui_prefs: nextUi }).eq('id', id);
          setUserProfile((p: any) => (p ? { ...p, ui_prefs: nextUi } : p));
          if (prefs.defaultTab) handleTabChange(String(prefs.defaultTab));
        }}
      />

      <AdminShell
        lang={lang}
        title={activeTitle}
        subtitle={dict.admin.title}
        userProfile={userProfile}
        dict={dict}
        permissions={menuPermissions}
        activeTab={activeTab}
        hiddenTabs={adminHiddenTabs}
        pinnedTabs={adminPinnedTabs}
        onTabChange={handleTabChange}
        onOpenCommandPalette={() => setIsPaletteOpen(true)}
        onOpenProfile={() => setIsProfileOpen(true)}
        onOpenTabPersonalization={() => setTabsDialogOpen(true)}
        onLogout={handleLogout}
      >
        {isProfileOpen && (
          <Dialog
            open={isProfileOpen}
            onClose={() => setIsProfileOpen(false)}
            overlayClassName="fixed inset-0 bg-black/50 dark:bg-black/70 z-[10000] flex items-center justify-center p-6 animate-in fade-in duration-300 text-left"
            panelClassName="bg-white dark:bg-black w-full max-w-md rounded-[2rem] p-8 border-2 border-black dark:border-white animate-in zoom-in-95 duration-300"
          >
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-xl font-black text-black dark:text-white">{dict.member.profileSettings}</h2>
              <button onClick={() => setIsProfileOpen(false)} className="p-2 bg-white dark:bg-black border-2 border-black dark:border-white hover:bg-green-50 dark:hover:bg-green-950 hover:text-green-600 dark:hover:text-green-500 hover:border-green-600 dark:hover:border-green-500 rounded-full transition text-black dark:text-white">
                <X size={24} />
              </button>
            </div>

            <form onSubmit={handleUpdateProfile} className="space-y-4">
              <div>
                <label className="text-[10px] font-black uppercase tracking-widest text-stone-400 dark:text-stone-500 px-1">{dict.member.firstName}</label>
                <input
                  type="text"
                  required
                  value={editProfile.first_name}
                  onChange={(e) => setEditProfile({ ...editProfile, first_name: e.target.value })}
                  className="w-full bg-white dark:bg-black border-2 border-black dark:border-white rounded-xl px-4 py-3 font-bold text-black dark:text-white placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:ring-2 focus:ring-green-500 transition outline-none"
                />
              </div>
              <div>
                <label className="text-[10px] font-black uppercase tracking-widest text-stone-400 dark:text-stone-500 px-1">{dict.member.lastName}</label>
                <input
                  type="text"
                  required
                  value={editProfile.last_name}
                  onChange={(e) => setEditProfile({ ...editProfile, last_name: e.target.value })}
                  className="w-full bg-white dark:bg-black border-2 border-black dark:border-white rounded-xl px-4 py-3 font-bold text-black dark:text-white placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:ring-2 focus:ring-green-500 transition outline-none"
                />
              </div>
              <div>
                <label className="text-[10px] font-black uppercase tracking-widest text-stone-400 dark:text-stone-500 px-1">{dict.member.emailLabel}</label>
                <input
                  type="email"
                  disabled
                  value={currentUser?.email || ''}
                  className="w-full bg-green-50/30 dark:bg-green-950/30 border-2 border-black dark:border-white rounded-xl px-4 py-3 font-bold text-stone-500 dark:text-stone-400 cursor-not-allowed outline-none"
                />
              </div>

              <div className="flex gap-3 pt-4">
                <button
                  type="button"
                  onClick={() => setIsProfileOpen(false)}
                  className="flex-1 py-3 bg-white dark:bg-black text-black dark:text-white border-2 border-black dark:border-white rounded-xl font-bold hover:bg-green-50 dark:hover:bg-green-950 hover:text-green-600 dark:hover:text-green-500 hover:border-green-600 dark:hover:border-green-500 transition"
                >
                  {dict.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={isSavingProfile}
                  className="flex-[2] py-3 bg-green-600 dark:bg-green-500 text-white dark:text-black border-2 border-green-700 dark:border-green-500 rounded-xl font-bold hover:bg-green-700 dark:hover:bg-green-400 transition flex items-center justify-center gap-2 disabled:opacity-70"
                >
                  {isSavingProfile ? <Loader2 size={20} className="animate-spin" /> : <ShieldCheck size={20} />}
                  {dict.common.saveChanges}
                </button>
              </div>
            </form>
          </Dialog>
        )}

        {activeHub?.subTabs && activeHub.subTabs.filter((x) => x.visible).length > 1 ? (
          <AdminSubTabs
            items={activeHub.subTabs.filter((x) => x.visible)}
            activeId={activeTab}
            onChange={handleTabChange}
            hiddenLabel={(dict.admin as any)?.moduleHiddenBadge || (lang === 'en' ? 'Hidden' : 'Skryté')}
            ariaLabel={activeHub.label}
          />
        ) : null}

        <div key={activeTab} className="animate-in fade-in slide-in-from-bottom-4 duration-500">
            {activeTab === 'analytics' && canView('analytics') && (
              <AnalyticsTab />
            )}

            {activeTab === 'approvals' && (canView('apps') || canView('refunds') || canView('blog_mod') || canView('moderation')) && (
              <ApprovalsTab dict={dict} onGoToTab={(tab: string) => handleTabChange(tab)} />
            )}

            {activeTab === 'links' && canView('links') && (
              <LinksTab dict={dict} readOnly={!canEdit('links')} />
            )}

            {activeTab === 'content' && canViewContent && (
              <ContentLibraryTab
                events={events}
                posts={posts}
                onGoToTab={(tab: string) => handleTabChange(tab)}
              />
            )}

            {activeTab === 'events' && canView('events') && (
              <EventsTab dict={dict} events={events} uploadImage={uploadImage} currentUser={currentUser} userProfile={userProfile} readOnly={!canEdit('events')} />
            )}
            
            {activeTab === 'blog' && canView('news') && (
              <NewsTab dict={dict} uploadImage={uploadImage} currentUser={currentUser} userProfile={userProfile} readOnly={!canEdit('news')} />
            )}

            {activeTab === 'messages' && canView('messages') && (
              <MessagesTab dict={dict} readOnly={!canEdit('messages')} />
            )}

            {activeTab === 'trustbox' && (permissions.can_manage_admins || permissions.trustbox_admin) && (
              <TrustBoxTab dict={dict} />
            )}

            {activeTab === 'users' && permissions.can_manage_admins && (
              <UsersTab dict={dict} />
            )}

            {activeTab === 'roles' && permissions.can_manage_admins && (
              <RolesTab dict={dict} />
            )}

            {activeTab === 'site_pages' && (permissions.can_manage_admins || permissions.site_pages_any || canView('site_pages')) && (
              <SiteConfigTab dict={dict} permissions={permissions} />
            )}

            {activeTab === 'db_health' && permissions.can_manage_admins && (
              <DbHealthTab />
            )}

            {activeTab === 'lost_found' && permissions.can_manage_admins && (
              <LostFoundTab dict={dict} />
            )}

            {activeTab === 'sos' && permissions.can_manage_admins && (
              <SosTab />
            )}

            {activeTab === 'linka' && permissions.can_manage_admins && (
              <LinkaTab />
            )}

            {activeTab === 'broken_links' && permissions.can_manage_admins && (
              <BrokenLinksTab />
            )}

            {activeTab === 'webhooks' && canView('integrations') && (
              <WebhooksTab readOnly={!canEdit('integrations')} />
            )}

            {activeTab === 'platform' && permissions.can_manage_admins && <PlatformTab lang={lang} />}
            {activeTab === 'security_policy' && permissions.can_manage_admins && <SecurityPolicyTab lang={lang} />}
            {activeTab === 'trash' && canView('trash') && <TrashTab lang={lang} canEdit={canEdit('trash')} isSuperadmin={!!permissions.can_manage_admins} />}
            {activeTab === 'pdf_branding' && canView('pdf_branding') && <PdfBrandingTab readOnly={!canEdit('pdf_branding')} />}
            {activeTab === 'pi' && canView('pi') && <PiAdminPanel readOnly={!canEdit('pi')} />}
            {activeTab === 'trustbox_anon' && permissions.trust_box_handler && <AnonTrustBoxTab lang={lang} />}
            {activeTab === 'account_security' && <AccountSecurityTab lang={lang} />}

            {activeTab === 'god_mode' && permissions.can_manage_admins && (
              <GodModeTab />
            )}

            {activeTab === 'badges' && permissions.can_manage_admins && (
              <BadgesTab uploadImage={uploadImage} />
            )}



            {activeTab === 'faq' && canView('faq') && (
              <FAQTab dict={dict} readOnly={!canEdit('faq')} />
            )}

            {activeTab === 'partners' && canView('partners') && (
              <PartnersTab dict={dict} uploadImage={uploadImage} readOnly={!canEdit('partners')} />
            )}

            {activeTab === 'apps' && canView('apps') && (
              <ApplicationsTab dict={dict} readOnly={!canEdit('apps')} />
            )}

            {activeTab === 'blog_mod' && canView('blog_mod') && (
              <BlogTab dict={dict} readOnly={!canEdit('blog_mod')} />
            )}

            {activeTab === 'reviews' && canView('reviews') && (
              <ReviewsTab dict={dict} readOnly={!canEdit('reviews')} />
            )}

            {activeTab === 'assets' && canView('assets') && (
              <AssetsTab dict={dict} readOnly={!canEdit('assets')} />
            )}

            {activeTab === 'budget' && canView('budget') && (
              <BudgetTab dict={dict} uploadImage={uploadImage} />
            )}

            {activeTab === 'invoices' && canViewFinance && (
              <InvoicesTab />
            )}

            {activeTab === 'billing' && canViewFinance && (
              <BillingTab dict={dict} />
            )}

            {activeTab === 'refunds' && canView('refunds') && (
              <RefundsTab dict={dict} />
            )}

            {activeTab === 'ticket_security' && canView('ticket_security') && (
              <TicketSecurityTab dict={dict} />
            )}

            {activeTab === 'promo_rules' && canView('events') && (
              <PromoRulesTab dict={dict} />
            )}

            {activeTab === 'moderation' && canView('moderation') && (
              <ModerationTab currentUser={currentUser} userProfile={userProfile} />
            )}

            {activeTab === 'projects' && canView('projects') && (
              <ProjectsTab lang={lang} readOnly={!canEdit('projects')} />
            )}

            {activeTab === 'shifts' && canView('shifts') && (
              <ShiftsTab lang={lang} readOnly={!canEdit('shifts')} />
            )}

            {activeTab === 'gamification' && canView('gamification') && <GamificationTab lang={lang} readOnly={!canEdit('gamification')} />}
            {activeTab === 'skills' && canView('skills') && <SkillMatrixTab lang={lang} />}
            {activeTab === 'wiki' && canView('wiki') && <WikiTab lang={lang} readOnly={!canEdit('wiki')} />}
            {activeTab === 'canteen' && canView('canteen') && <CanteenTab lang={lang} readOnly={!canEdit('canteen')} />}
            {activeTab === 'inventory' && canView('inventory') && <InventoryTab lang={lang} readOnly={!canEdit('inventory')} />}
            {activeTab === 'archive_docs' && canView('archive_docs') && <ArchiveDocsTab lang={lang} readOnly={!canEdit('archive_docs')} scope="admin" />}
            {activeTab === 'reports' && canView('reports') && <ReportsTab lang={lang} />}
            {activeTab === 'event_live' && canView('event_live') && <EventLiveTab lang={lang} readOnly={!canEdit('event_live')} />}
            {activeTab === 'ball' && canView('ball') && <BallTab lang={lang} readOnly={!canEdit('ball')} />}
            {activeTab === 'mentoring' && canView('mentoring') && <MentoringTab lang={lang} readOnly={!canEdit('mentoring')} />}
            {activeTab === 'pr' && canView('pr') && <PrTab lang={lang} readOnly={!canEdit('pr')} />}
            {activeTab === 'editorial' && canView('editorial') && <EditorialCalendarTab readOnly={!canEdit('editorial')} />}
            {activeTab === 'tutoring' && canView('tutoring') && <TutoringTab lang={lang} readOnly={!canEdit('tutoring')} />}
            {activeTab === 'gdpr' && canView('gdpr') && <GdprTab lang={lang} readOnly={!canEdit('gdpr')} />}
            {activeTab === 'merch' && canView('merch') && (
              <MerchTab lang={lang} uploadImage={uploadImage} readOnly={!canEdit('merch')} />
            )}

            {activeTab === 'roadmap' && canView('roadmap') && (
              <RoadmapTab lang={lang} readOnly={!canEdit('roadmap')} />
            )}

            {activeTab === 'meetings' && canView('meetings') && (
              <MeetingsTab dict={dict} readOnly={!canEdit('meetings')} />
            )}

            {activeTab === 'governance' && canView('governance') && (
              <GovernanceTab dict={dict} />
            )}

            {activeTab === 'board' && permissions.can_manage_admins && (
              <BoardTab uploadImage={uploadImage} />
            )}

            {activeTab === 'documents' && canView('documents') && (
              <DocumentsTab dict={dict} uploadFile={uploadImage} readOnly={!canEdit('documents')} />
            )}

            {activeTab === 'quizzes' && canView('quizzes') && (
              <QuizzesTab dict={dict} readOnly={!canEdit('quizzes')} />
            )}

            {activeTab === 'polls' && canView('polls') && (
              <PollsTab dict={dict} />
            )}

            {activeTab === 'bank_sync' && canView('payments') && (
              <BankSyncTab lang={lang} readOnly={!canEdit('payments')} />
            )}

            {activeTab === 'voting' && canView('voting') && (
              <VotingTab lang={lang} readOnly={!canEdit('voting')} />
            )}

            {activeTab === 'jobs' && canView('jobs') && (
               <JobsTab dict={dict} readOnly={!canEdit('jobs')} />
             )}
   
            {activeTab === 'schedule' && canView('schedule') && (
              <ScheduleTab dict={dict} readOnly={!canEdit('schedule')} />
            )}

            {activeTab === 'guide' && canView('guide') && (
              <GuideTab dict={dict} readOnly={!canEdit('guide')} />
            )}

            {activeTab === 'hours' && canView('hours') && (
              <OpeningHoursTab dict={dict} readOnly={!canEdit('hours')} />
            )}

            {activeTab === 'discounts' && canView('discounts') && (
              <DiscountsTab dict={dict} readOnly={!canEdit('discounts')} />
            )}

            {activeTab === 'hunts' && canView('hunts') && (
              <HuntsTab dict={dict} readOnly={!canEdit('hunts')} />
            )}

            {activeTab === 'feedback' && canView('feedback') && (
              <FeedbackTab dict={dict} readOnly={!canEdit('feedback')} />
            )}
             {activeTab === 'banners' && canView('banners') && (
              <BannersTab dict={dict} />
             )}

            {activeTab === 'logs' && canView('logs') && (
              <LogsTab readOnly={!canEdit('logs')} />
            )}

            {activeTab === 'newsletter' && canView('newsletter') && (
              <NewsletterTab dict={dict} />
            )}

            {activeTab === 'queue' && permissions.can_manage_admins && (
              <QueueTab dict={dict} />
            )}

            {activeTab === 'email_settings' && canView('email_settings') && (
              <EmailSettingsTab dict={dict} />
            )}

            {activeTab === 'email_templates' && canView('email_settings') && (
              <EmailTemplatesTab />
            )}

            {activeTab === 'automation' && canView('email_settings') && (
              <AutomationTab dict={dict} />
            )}

            {activeTab === 'payment_settings' && permissions.can_manage_admins && (
              <PaymentSettingsTab dict={dict} />
            )}

            {activeTab === 'qr' && canView('qr') && (
              <QRTab dict={dict} readOnly={!canEdit('qr')} />
            )}

            {activeTab === 'tickets' && canView('events') && (
              <TicketsTab />
            )}

            {activeTab === 'gallery' && canView('gallery') && (
              <GalleryTab dict={dict} uploadImage={uploadImage} readOnly={!canEdit('gallery')} currentUser={currentUser} events={events} posts={posts} />
            )}

            {activeTab === 'og_preview' && canView('og_preview') && (
              <OgPreviewTab />
            )}

            {activeTab === 'books' && canView('books') && (
              <BooksTab dict={dict} readOnly={!canEdit('books')} />
            )}

            {activeTab === 'archive' && canView('archive') && (
              <ArchiveTab dict={dict} />
            )}

            {activeTab === 'map' && canView('map') && (
              <MapTab dict={dict} readOnly={!canEdit('map')} />
            )}
        </div>
      </AdminShell>
    </>
  );
}
