import {
  Utensils,
  GraduationCap,
  ShoppingBag,
  Archive,
  BarChart3,
  BookOpen,
  Briefcase,
  Calendar,
  Clock,
  FileSearch,
  FileText,
  FolderKanban,
  Globe,
  HelpCircle,
  Image as ImageIcon,
  Mail,
  Inbox,
  Map as MapIcon,
  MessageSquare,
  Bot,
  QrCode,
  RefreshCcw,
  Server,
  ShieldCheck,
  Megaphone,
  Shield,
  Star,
  Tag,
  Users,
  UserPlus,
  Wallet,
  KeyRound,
  Search,
  Link2,
  Siren,
  Wrench,
  Award,
  Webhook,
  Phone,
  ClipboardCheck,
  Link as LinkIcon,
  Gavel,
  Landmark,
  CalendarClock,
  Route,
  Crown,
  HeartHandshake,
  Sparkles,
} from 'lucide-react';
import type { Dictionary } from '@/lib/dictionary-types';

export type AdminMenuItem = {
  id: string;
  label: string;
  icon: any;
  visible: boolean;
};

export type AdminMenuGroup = {
  title: string;
  items: AdminMenuItem[];
};

/** Záložky adminu patřící modulům z `lib/site/modules.ts`: když je modul „hidden“, záložka se nezobrazí. */
const TAB_MODULE: Record<string, string> = {
  merch: 'eshop',
  inventory: 'pujcovna',
  polls: 'hlasovani',
  voting: 'hlasovani',
  schedule: 'harmonogram',
  canteen: 'menza',
  mentoring: 'patroni',
  gamification: 'gamifikace',
  badges: 'gamifikace',
  trustbox_anon: 'schranka_anon',
};

/**
 * Menu Pupen Control v šesti kompaktních sekcích. Každé id se vyskytuje právě jednou,
 * skupiny bez viditelné položky se vyřadí a záložky vypnutých modulů se skryjí
 * (mapa viditelnosti přichází v `permissions.module_visibility` z /api/site-config).
 */
export function buildAdminMenuGroups(dict: Dictionary, permissions: any): AdminMenuGroup[] {
  const canView = (module: string) =>
    permissions.can_manage_admins || permissions[`can_view_${module}`] || permissions[`can_edit_${module}`];
  const superadmin = !!permissions.can_manage_admins;
  const modules: Record<string, string> | null =
    permissions.module_visibility && typeof permissions.module_visibility === 'object' ? permissions.module_visibility : null;
  const moduleOn = (tabId: string) => {
    const mod = TAB_MODULE[tabId];
    return !mod || !modules || modules[mod] !== 'hidden';
  };

  const canViewContent = canView('news') || canView('events') || canView('faq') || canView('site_pages');
  const canViewFinance = canView('budget') || superadmin;
  const canViewApprovals = canView('apps') || canView('refunds') || canView('blog_mod') || canView('moderation');
  const a = dict.admin as Dictionary['admin'] & Record<string, string>;

  const groups: AdminMenuGroup[] = [
    {
      title: a.navGroupOverview || 'Přehled',
      items: [
        { id: 'approvals', label: a.tabApprovals, icon: ClipboardCheck, visible: canViewApprovals },
        { id: 'analytics', label: a.tabAnalytics, icon: BarChart3, visible: canView('analytics') },
        { id: 'reports', label: a.tabReports, icon: FileText, visible: canView('reports') },
        { id: 'editorial', label: a.tabEditorial, icon: CalendarClock, visible: canView('editorial') },
      ],
    },
    {
      title: a.navGroupEvents || 'Akce & Kalendář',
      items: [
        { id: 'events', label: a.tabEvents, icon: Calendar, visible: canView('events') },
        { id: 'tickets', label: a.tabTickets, icon: QrCode, visible: canView('events') },
        { id: 'event_live', label: a.tabEventLive, icon: Megaphone, visible: canView('event_live') },
        { id: 'promo_rules', label: a.tabPromoRules, icon: Tag, visible: canView('events') },
        { id: 'ticket_security', label: a.tabTicketSecurity, icon: Shield, visible: canView('ticket_security') },
        { id: 'shifts', label: a.tabShifts, icon: CalendarClock, visible: canView('shifts') },
        { id: 'ball', label: a.tabBall, icon: Crown, visible: canView('ball') },
        { id: 'schedule', label: a.tabSchedule, icon: Calendar, visible: canView('schedule') },
        { id: 'hours', label: a.tabHours, icon: Clock, visible: canView('hours') },
        { id: 'hunts', label: a.tabHunts, icon: MapIcon, visible: canView('hunts') },
        { id: 'quizzes', label: a.tabQuizzes, icon: Briefcase, visible: canView('quizzes') },
      ],
    },
    {
      title: a.navGroupContent || 'Obsah & Web',
      items: [
        { id: 'content', label: a.tabContent, icon: FileText, visible: canViewContent },
        { id: 'site_pages', label: a.tabSitePages, icon: Globe, visible: superadmin || permissions.site_pages_any || canView('site_pages') },
        { id: 'blog', label: a.tabNews, icon: FileText, visible: canView('news') },
        { id: 'blog_mod', label: a.tabBlog, icon: FileText, visible: canView('blog_mod') },
        { id: 'gallery', label: a.tabGallery, icon: ImageIcon, visible: canView('gallery') },
        { id: 'faq', label: a.tabFaq, icon: HelpCircle, visible: canView('faq') },
        { id: 'banners', label: a.tabBanners, icon: Tag, visible: canView('banners') },
        { id: 'newsletter', label: a.tabNewsletter, icon: Mail, visible: canView('newsletter') },
        { id: 'pr', label: a.tabPr, icon: Megaphone, visible: canView('pr') },
        { id: 'partners', label: a.tabPartners, icon: Users, visible: canView('partners') },
        { id: 'documents', label: a.tabDocuments, icon: FileText, visible: canView('documents') },
        { id: 'archive', label: a.tabArchive, icon: Archive, visible: canView('archive') },
        { id: 'guide', label: a.tabGuide, icon: BookOpen, visible: canView('guide') },
        { id: 'reviews', label: a.tabReviews, icon: Star, visible: canView('reviews') },
        { id: 'books', label: a.tabBooks, icon: BookOpen, visible: canView('books') },
        { id: 'jobs', label: a.tabJobs, icon: Briefcase, visible: canView('jobs') },
        { id: 'discounts', label: a.tabDiscounts, icon: Tag, visible: canView('discounts') },
        { id: 'tutoring', label: a.tabTutoring, icon: GraduationCap, visible: canView('tutoring') },
        { id: 'mentoring', label: a.tabMentoring, icon: HeartHandshake, visible: canView('mentoring') },
        { id: 'canteen', label: a.tabCanteen, icon: Utensils, visible: canView('canteen') },
        { id: 'map', label: a.tabMap, icon: MapIcon, visible: canView('map') },
        { id: 'lost_found', label: a.tabLostFound, icon: Search, visible: superadmin },
        { id: 'sos', label: a.tabSos, icon: Siren, visible: superadmin },
        { id: 'linka', label: a.tabLinka, icon: Phone, visible: superadmin },
        { id: 'links', label: a.tabLinks, icon: LinkIcon, visible: canView('links') },
        { id: 'qr', label: a.tabQr, icon: QrCode, visible: canView('qr') },
        { id: 'og_preview', label: a.tabOgPreview, icon: Globe, visible: canView('og_preview') },
      ],
    },
    {
      title: a.navGroupMembers || 'Členové & Komunita',
      items: [
        { id: 'apps', label: a.tabApplications, icon: UserPlus, visible: canView('apps') },
        { id: 'users', label: a.tabUsers, icon: Users, visible: superadmin },
        { id: 'board', label: a.tabBoard, icon: Users, visible: superadmin },
        { id: 'roles', label: a.tabRoles, icon: ShieldCheck, visible: superadmin },
        { id: 'messages', label: a.tabMessages, icon: MessageSquare, visible: canView('messages') },
        { id: 'voting', label: a.tabVoting, icon: Gavel, visible: canView('voting') },
        { id: 'polls', label: a.tabPolls, icon: BarChart3, visible: canView('polls') },
        { id: 'meetings', label: a.tabMeetings, icon: Users, visible: canView('meetings') },
        { id: 'governance', label: a.tabGovernance, icon: ShieldCheck, visible: canView('governance') },
        { id: 'trustbox', label: a.tabTrustbox, icon: Inbox, visible: superadmin || permissions.trustbox_admin },
        { id: 'trustbox_anon', label: a.tabTrustboxAnon, icon: ShieldCheck, visible: !!permissions.trust_box_handler },
        { id: 'feedback', label: a.tabFeedback, icon: MessageSquare, visible: canView('feedback') },
        { id: 'moderation', label: a.tabModeration, icon: Shield, visible: canView('moderation') },
        { id: 'projects', label: a.tabProjects, icon: FolderKanban, visible: canView('projects') },
        { id: 'gamification', label: a.tabGamification, icon: Star, visible: canView('gamification') },
        { id: 'badges', label: a.tabBadges, icon: Award, visible: superadmin },
        { id: 'skills', label: a.tabSkills, icon: Tag, visible: canView('skills') },
        { id: 'wiki', label: a.tabWiki, icon: BookOpen, visible: canView('wiki') },
        { id: 'archive_docs', label: a.tabArchiveDocs, icon: Archive, visible: canView('archive_docs') },
      ],
    },
    {
      title: a.navGroupOps || 'Provoz, Finance & Sklad',
      items: [
        { id: 'budget', label: a.tabBudget, icon: Wallet, visible: canView('budget') },
        { id: 'invoices', label: a.tabInvoices, icon: FileText, visible: canViewFinance },
        { id: 'billing', label: a.tabBilling, icon: FileText, visible: canViewFinance },
        { id: 'bank_sync', label: a.tabBankSync, icon: Landmark, visible: canView('payments') },
        { id: 'refunds', label: a.tabRefunds, icon: RefreshCcw, visible: canView('refunds') },
        { id: 'payment_settings', label: a.tabPaymentSettings, icon: Wallet, visible: superadmin },
        { id: 'merch', label: a.tabMerch, icon: ShoppingBag, visible: canView('merch') },
        { id: 'inventory', label: a.tabInventory, icon: Archive, visible: canView('inventory') },
        // Starší evidence majetku (tabulka `assets`) – jen pokud chybí oprávnění na novou půjčovnu, ať nevznikají duplicity.
        { id: 'assets', label: a.tabAssets, icon: Archive, visible: canView('assets') && !canView('inventory') },
        { id: 'email_settings', label: a.tabEmailSettings, icon: Server, visible: canView('email_settings') },
        { id: 'email_templates', label: a.tabEmailTemplates, icon: Mail, visible: canView('email_settings') },
        { id: 'automation', label: a.tabAutomation, icon: Bot, visible: canView('email_settings') },
        { id: 'queue', label: a.tabEmailQueue, icon: Inbox, visible: superadmin },
        { id: 'pdf_branding', label: a.tabPdfBranding, icon: FileText, visible: canView('pdf_branding') },
      ],
    },
    {
      title: a.navGroupSecurity || 'Zabezpečení, GDPR & Systém',
      items: [
        { id: 'gdpr', label: a.tabGdpr, icon: ShieldCheck, visible: canView('gdpr') },
        { id: 'security_policy', label: a.tabSecurityPolicy, icon: KeyRound, visible: superadmin },
        { id: 'account_security', label: a.tabAccountSecurity, icon: ShieldCheck, visible: true },
        { id: 'logs', label: a.tabLogs, icon: FileSearch, visible: canView('logs') },
        { id: 'trash', label: a.tabTrash, icon: Archive, visible: canView('trash') },
        { id: 'platform', label: a.tabPlatform, icon: Shield, visible: superadmin },
        { id: 'pi', label: a.tabPi, icon: Sparkles, visible: canView('pi') },
        { id: 'webhooks', label: a.tabWebhooks, icon: Webhook, visible: canView('integrations') },
        { id: 'db_health', label: a.tabDbHealth, icon: Server, visible: superadmin },
        { id: 'broken_links', label: a.tabBrokenLinks, icon: Link2, visible: superadmin },
        { id: 'roadmap', label: a.tabRoadmap, icon: Route, visible: canView('roadmap') },
        { id: 'god_mode', label: a.tabMaintenance, icon: Wrench, visible: superadmin },
      ],
    },
  ];

  const seen = new Set<string>();
  return groups
    .map((g) => ({
      ...g,
      items: g.items
        .filter((it) => {
          if (seen.has(it.id)) return false;
          seen.add(it.id);
          return true;
        })
        .map((it) => ({ ...it, visible: !!it.visible && moduleOn(it.id) })),
    }))
    .filter((g) => g.items.some((it) => it.visible));
}
