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

export function buildAdminMenuGroups(dict: Dictionary, permissions: any): AdminMenuGroup[] {
  const canView = (module: string) =>
    permissions.can_manage_admins || permissions[`can_view_${module}`] || permissions[`can_edit_${module}`];

  const canViewContent = canView('news') || canView('events') || canView('faq') || canView('site_pages');
  const canViewFinance = canView('budget') || permissions.can_manage_admins;
  const canViewApprovals = canView('apps') || canView('refunds') || canView('blog_mod') || canView('moderation');

  return [
    {
      title: dict.admin.navContent,
      items: [
        { id: 'approvals', label: dict.admin.tabApprovals, icon: ClipboardCheck, visible: canViewApprovals },
        { id: 'content', label: dict.admin.tabContent, icon: FileText, visible: canViewContent },
        { id: 'site_pages', label: dict.admin.tabSitePages, icon: Globe, visible: permissions.can_manage_admins || permissions.site_pages_any || canView('site_pages') },
        { id: 'events', label: dict.admin.tabEvents, icon: Calendar, visible: canView('events') },
        { id: 'blog', label: dict.admin.tabNews, icon: FileText, visible: canView('news') },
        { id: 'blog_mod', label: dict.admin.tabBlog, icon: FileText, visible: canView('blog_mod') },
        { id: 'gallery', label: dict.admin.tabGallery, icon: ImageIcon, visible: canView('gallery') },
        { id: 'banners', label: dict.admin.tabBanners, icon: Tag, visible: canView('banners') },
        { id: 'faq', label: dict.admin.tabFaq, icon: HelpCircle, visible: canView('faq') },
        { id: 'partners', label: dict.admin.tabPartners, icon: Users, visible: canView('partners') },
        { id: 'reviews', label: dict.admin.tabReviews, icon: Star, visible: canView('reviews') },
        { id: 'documents', label: dict.admin.tabDocuments, icon: FileText, visible: canView('documents') },
        { id: 'archive', label: dict.admin.tabArchive, icon: Archive, visible: canView('archive') },
        { id: 'og_preview', label: dict.admin.tabOgPreview, icon: Globe, visible: canView('og_preview') },
        { id: 'links', label: dict.admin.tabLinks, icon: LinkIcon, visible: canView('links') },
        { id: 'editorial', label: dict.admin.tabEditorial, icon: CalendarClock, visible: canView('editorial') },
      ],
    },
    {
      title: dict.admin.navCommunity,
      items: [
        { id: 'apps', label: dict.admin.tabApplications, icon: UserPlus, visible: canView('apps') },
        { id: 'messages', label: dict.admin.tabMessages, icon: MessageSquare, visible: canView('messages') },
        { id: 'badges', label: dict.admin.tabBadges, icon: Award, visible: permissions.can_manage_admins },
        { id: 'trustbox', label: dict.admin.tabTrustbox, icon: Inbox, visible: permissions.can_manage_admins || permissions.trustbox_admin },
        { id: 'trustbox_anon', label: dict.admin.tabTrustboxAnon, icon: ShieldCheck, visible: !!permissions.trust_box_handler },
        { id: 'gdpr', label: dict.admin.tabGdpr, icon: ShieldCheck, visible: canView('gdpr') },
        { id: 'polls', label: dict.admin.tabPolls, icon: BarChart3, visible: canView('polls') },
        { id: 'voting', label: dict.admin.tabVoting, icon: Gavel, visible: canView('voting') },
        { id: 'feedback', label: dict.admin.tabFeedback, icon: MessageSquare, visible: canView('feedback') },
        { id: 'projects', label: dict.admin.tabProjects, icon: FolderKanban, visible: canView('projects') },
        { id: 'shifts', label: dict.admin.tabShifts, icon: CalendarClock, visible: canView('shifts') },
        { id: 'gamification', label: dict.admin.tabGamification, icon: Star, visible: canView('gamification') },
        { id: 'skills', label: dict.admin.tabSkills, icon: Tag, visible: canView('skills') },
        { id: 'wiki', label: dict.admin.tabWiki, icon: BookOpen, visible: canView('wiki') },
        { id: 'canteen', label: dict.admin.tabCanteen, icon: Utensils, visible: canView('canteen') },
        { id: 'tutoring', label: dict.admin.tabTutoring, icon: GraduationCap, visible: canView('tutoring') },
        { id: 'mentoring', label: dict.admin.tabMentoring, icon: HeartHandshake, visible: canView('mentoring') },
        { id: 'event_live', label: dict.admin.tabEventLive, icon: Megaphone, visible: canView('event_live') },
        { id: 'ball', label: dict.admin.tabBall, icon: Crown, visible: canView('ball') },
        { id: 'inventory', label: dict.admin.tabInventory, icon: Archive, visible: canView('inventory') },
        { id: 'archive_docs', label: dict.admin.tabArchiveDocs, icon: Archive, visible: canView('archive_docs') },
        { id: 'pr', label: dict.admin.tabPr, icon: Megaphone, visible: canView('pr') },
        { id: 'moderation', label: dict.admin.tabModeration, icon: Shield, visible: canView('moderation') },
        { id: 'meetings', label: dict.admin.tabMeetings, icon: Users, visible: canView('meetings') },
        { id: 'governance', label: dict.admin.tabGovernance, icon: ShieldCheck, visible: canView('governance') },
        { id: 'board', label: dict.admin.tabBoard, icon: Users, visible: permissions.can_manage_admins },
        { id: 'users', label: dict.admin.tabUsers, icon: Users, visible: permissions.can_manage_admins },
        { id: 'roles', label: dict.admin.tabRoles, icon: ShieldCheck, visible: permissions.can_manage_admins },
      ],
    },
    {
      title: dict.admin.navStudents,
      items: [
        { id: 'guide', label: dict.admin.tabGuide, icon: BookOpen, visible: canView('guide') },
        { id: 'schedule', label: dict.admin.tabSchedule, icon: Calendar, visible: canView('schedule') },
        { id: 'hours', label: dict.admin.tabHours, icon: Clock, visible: canView('hours') },
        { id: 'jobs', label: dict.admin.tabJobs, icon: Briefcase, visible: canView('jobs') },
        { id: 'quizzes', label: dict.admin.tabQuizzes, icon: Briefcase, visible: canView('quizzes') },
        { id: 'discounts', label: dict.admin.tabDiscounts, icon: Tag, visible: canView('discounts') },
        { id: 'books', label: dict.admin.tabBooks, icon: BookOpen, visible: canView('books') },
        { id: 'map', label: dict.admin.tabMap, icon: MapIcon, visible: canView('map') },
        { id: 'hunts', label: dict.admin.tabHunts, icon: MapIcon, visible: canView('hunts') },
        { id: 'qr', label: dict.admin.tabQr, icon: QrCode, visible: canView('qr') },
        { id: 'linka', label: dict.admin.tabLinka, icon: Phone, visible: permissions.can_manage_admins },
        { id: 'lost_found', label: dict.admin.tabLostFound, icon: KeyRound, visible: permissions.can_manage_admins },
        { id: 'sos', label: dict.admin.tabSos, icon: Siren, visible: permissions.can_manage_admins },
        { id: 'assets', label: dict.admin.tabAssets, icon: ShieldCheck, visible: canView('assets') },
      ],
    },
    {
      title: dict.admin.navFinance,
      items: [
        { id: 'budget', label: dict.admin.tabBudget, icon: Wallet, visible: canView('budget') },
        { id: 'invoices', label: dict.admin.tabInvoices, icon: FileText, visible: canViewFinance },
        { id: 'billing', label: dict.admin.tabBilling, icon: FileText, visible: canViewFinance },
        { id: 'bank_sync', label: dict.admin.tabBankSync, icon: Landmark, visible: canView('payments') },
        { id: 'merch', label: dict.admin.tabMerch, icon: ShoppingBag, visible: canView('merch') },
        { id: 'refunds', label: dict.admin.tabRefunds, icon: RefreshCcw, visible: canView('refunds') },
        { id: 'promo_rules', label: dict.admin.tabPromoRules, icon: Tag, visible: canView('events') },
        { id: 'tickets', label: dict.admin.tabTickets, icon: QrCode, visible: canView('events') },
        { id: 'ticket_security', label: dict.admin.tabTicketSecurity, icon: Shield, visible: canView('ticket_security') },
      ],
    },
    {
      title: dict.admin.navSystem,
      items: [
        { id: 'analytics', label: dict.admin.tabAnalytics, icon: BarChart3, visible: canView('analytics') },
        { id: 'reports', label: dict.admin.tabReports, icon: FileText, visible: canView('reports') },
        { id: 'logs', label: dict.admin.tabLogs, icon: FileSearch, visible: canView('logs') },
        { id: 'newsletter', label: dict.admin.tabNewsletter, icon: Mail, visible: canView('newsletter') },
        { id: 'roadmap', label: dict.admin.tabRoadmap, icon: Route, visible: canView('roadmap') },
        { id: 'email_settings', label: dict.admin.tabEmailSettings, icon: Server, visible: canView('email_settings') },
        { id: 'email_templates', label: dict.admin.tabEmailTemplates, icon: Mail, visible: canView('email_settings') },
        { id: 'automation', label: dict.admin.tabAutomation, icon: Bot, visible: canView('email_settings') },
        { id: 'queue', label: dict.admin.tabEmailQueue, icon: Inbox, visible: permissions.can_manage_admins },
        { id: 'payment_settings', label: dict.admin.tabPaymentSettings, icon: Wallet, visible: permissions.can_manage_admins },
        { id: 'db_health', label: dict.admin.tabDbHealth, icon: Server, visible: permissions.can_manage_admins },
        { id: 'broken_links', label: dict.admin.tabBrokenLinks, icon: Link2, visible: permissions.can_manage_admins },
        { id: 'webhooks', label: dict.admin.tabWebhooks, icon: Webhook, visible: canView('integrations') },
        { id: 'platform', label: dict.admin.tabPlatform, icon: Shield, visible: permissions.can_manage_admins },
        { id: 'security_policy', label: dict.admin.tabSecurityPolicy, icon: KeyRound, visible: permissions.can_manage_admins },
        { id: 'trash', label: dict.admin.tabTrash, icon: Archive, visible: canView('trash') },
        { id: 'pdf_branding', label: dict.admin.tabPdfBranding, icon: FileText, visible: canView('pdf_branding') },
        { id: 'pi', label: dict.admin.tabPi, icon: Sparkles, visible: canView('pi') },
        { id: 'account_security', label: dict.admin.tabAccountSecurity, icon: ShieldCheck, visible: true },
        { id: 'god_mode', label: dict.admin.tabMaintenance, icon: Wrench, visible: permissions.can_manage_admins },
      ],
    },
  ];
}
