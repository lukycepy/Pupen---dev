import {
  Utensils,
  ShoppingBag,
  Archive,
  BarChart3,
  BookOpen,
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
  MessageSquare,
  QrCode,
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
  Siren,
  Wrench,
  Sparkles,
  Gavel,
  CalendarClock,
  Route,
  Crown,
  Link as LinkIcon,
  ClipboardCheck,
  Map as MapIcon,
} from 'lucide-react';
import type { Dictionary } from '@/lib/dictionary-types';

export type AdminMenuItem = {
  id: string;
  label: string;
  icon: any;
  visible: boolean;
  /** Záložka patří modulu, který je v `module_settings` nastaven na „hidden“ (zobrazí se odznak „Skryté“). */
  hiddenModule?: boolean;
  /** Hub: položka v sidebaru, jejíž obsah tvoří podzáložky (každá podzáložka = původní samostatný tab). */
  subTabs?: AdminMenuItem[];
};

export type AdminMenuGroup = {
  title: string;
  items: AdminMenuItem[];
};

/** Záložky adminu patřící modulům z `lib/site/modules.ts`. */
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
  pi: 'ai_assistant',
  webhooks: 'webhooks',
};

export const HUB_PREFIX = 'hub_';

/**
 * Menu Pupen Control. Příbuzné nebo duplicitní záložky jsou sloučené do hubů s podzáložkami,
 * takže sidebar má jen hlavní položky. Id podzáložek zůstávají původní (staré odkazy `#queue`
 * apod. dál fungují). Záložky vypnutých modulů se přesouvají do sekce „Provoz a moduly“
 * s odznakem „Skryté“ (mapa viditelnosti přichází v `permissions.module_visibility`).
 */
export function buildAdminMenuGroups(dict: Dictionary, permissions: any): AdminMenuGroup[] {
  const canView = (module: string) =>
    permissions.can_manage_admins || permissions[`can_view_${module}`] || permissions[`can_edit_${module}`];
  const superadmin = !!permissions.can_manage_admins;
  const modules: Record<string, string> | null =
    permissions.module_visibility && typeof permissions.module_visibility === 'object' ? permissions.module_visibility : null;
  const moduleHidden = (tabId: string) => {
    const mod = TAB_MODULE[tabId];
    return !!mod && !!modules && modules[mod] === 'hidden';
  };

  const canViewContent = canView('news') || canView('events') || canView('faq') || canView('site_pages');
  const canViewFinance = canView('budget') || superadmin;
  const canViewApprovals = canView('apps') || canView('refunds') || canView('blog_mod') || canView('moderation');
  const a = dict.admin as Dictionary['admin'] & Record<string, string>;
  const L = (key: string, fallback: string) => (typeof a[key] === 'string' && a[key] ? a[key] : fallback);

  const leaf = (id: string, label: string, icon: any, visible: unknown): AdminMenuItem => ({ id, label, icon, visible: !!visible });
  const hub = (id: string, label: string, icon: any, subTabs: AdminMenuItem[]): AdminMenuItem => ({
    id: `${HUB_PREFIX}${id}`,
    label,
    icon,
    visible: false,
    subTabs,
  });

  const groups: AdminMenuGroup[] = [
    {
      title: a.navGroupOverview || 'Přehled',
      items: [
        leaf('approvals', a.tabApprovals, ClipboardCheck, canViewApprovals),
        hub('insights', L('hubInsights', 'Přehledy & analytika'), BarChart3, [
          leaf('analytics', a.tabAnalytics, BarChart3, canView('analytics')),
          leaf('reports', a.tabReports, FileText, canView('reports')),
        ]),
        leaf('editorial', a.tabEditorial, CalendarClock, canView('editorial')),
      ],
    },
    {
      title: a.navGroupEvents || 'Akce & Kalendář',
      items: [
        leaf('events', a.tabEvents, Calendar, canView('events')),
        hub('tickets', L('hubTickets', 'Vstupenky & prodej'), QrCode, [
          leaf('tickets', a.tabTickets, QrCode, canView('events')),
          leaf('promo_rules', a.tabPromoRules, Tag, canView('events')),
          leaf('ticket_security', a.tabTicketSecurity, Shield, canView('ticket_security')),
        ]),
        leaf('event_live', a.tabEventLive, Megaphone, canView('event_live')),
        leaf('shifts', a.tabShifts, CalendarClock, canView('shifts')),
        leaf('ball', a.tabBall, Crown, canView('ball')),
        hub('schedule', L('hubSchedule', 'Harmonogram & otevírací doba'), Clock, [
          leaf('schedule', a.tabSchedule, Calendar, canView('schedule')),
          leaf('hours', a.tabHours, Clock, canView('hours')),
        ]),
        hub('games', L('hubGames', 'Bojovky & kvízy'), MapIcon, [
          leaf('hunts', a.tabHunts, MapIcon, canView('hunts')),
          leaf('quizzes', a.tabQuizzes, HelpCircle, canView('quizzes')),
        ]),
      ],
    },
    {
      title: a.navGroupContent || 'Obsah & Web',
      items: [
        leaf('content', a.tabContent, FileText, canViewContent),
        hub('web', L('hubWeb', 'Web & stránky'), Globe, [
          leaf('site_pages', a.tabSitePages, Globe, superadmin || permissions.site_pages_any || canView('site_pages')),
          leaf('banners', a.tabBanners, Tag, canView('banners')),
        ]),
        hub('news', L('hubNews', 'Novinky & blog'), FileText, [
          leaf('blog', a.tabNews, FileText, canView('news')),
          leaf('blog_mod', a.tabBlog, FileText, canView('blog_mod')),
        ]),
        leaf('gallery', a.tabGallery, ImageIcon, canView('gallery')),
        hub('help', L('hubFaqGuide', 'FAQ & průvodce'), HelpCircle, [
          leaf('faq', a.tabFaq, HelpCircle, canView('faq')),
          leaf('guide', a.tabGuide, BookOpen, canView('guide')),
        ]),
        leaf('newsletter', a.tabNewsletter, Mail, canView('newsletter')),
        leaf('pr', a.tabPr, Megaphone, canView('pr')),
        leaf('partners', a.tabPartners, Users, canView('partners')),
        hub('documents', L('hubDocuments', 'Dokumenty & archiv'), Archive, [
          leaf('documents', a.tabDocuments, FileText, canView('documents')),
          leaf('archive', a.tabArchive, Archive, canView('archive')),
          leaf('archive_docs', a.tabArchiveDocs, Archive, canView('archive_docs')),
          leaf('pdf_branding', a.tabPdfBranding, FileText, canView('pdf_branding')),
        ]),
        hub('services', L('hubServices', 'Studentské služby'), BookOpen, [
          leaf('books', a.tabBooks, BookOpen, canView('books')),
          leaf('jobs', a.tabJobs, FolderKanban, canView('jobs')),
          leaf('discounts', a.tabDiscounts, Tag, canView('discounts')),
          leaf('tutoring', a.tabTutoring, BookOpen, canView('tutoring')),
          leaf('mentoring', a.tabMentoring, Users, canView('mentoring')),
          leaf('canteen', a.tabCanteen, Utensils, canView('canteen')),
          leaf('map', a.tabMap, MapIcon, canView('map')),
        ]),
        hub('safety', L('hubSafety', 'Pomoc & ztráty'), Siren, [
          leaf('sos', a.tabSos, Siren, superadmin),
          leaf('linka', a.tabLinka, Siren, superadmin),
          leaf('lost_found', a.tabLostFound, KeyRound, superadmin),
        ]),
        hub('links', L('hubLinks', 'Odkazy, QR & náhledy'), LinkIcon, [
          leaf('links', a.tabLinks, LinkIcon, canView('links')),
          leaf('qr', a.tabQr, QrCode, canView('qr')),
          leaf('og_preview', a.tabOgPreview, Globe, canView('og_preview')),
        ]),
        leaf('reviews', a.tabReviews, Star, canView('reviews')),
      ],
    },
    {
      title: a.navGroupMembers || 'Členové & Komunita',
      items: [
        leaf('apps', a.tabApplications, UserPlus, canView('apps')),
        hub('people', L('hubPeople', 'Uživatelé, role & výbor'), Users, [
          leaf('users', a.tabUsers, Users, superadmin),
          leaf('roles', a.tabRoles, ShieldCheck, superadmin),
          leaf('board', a.tabBoard, Users, superadmin),
        ]),
        leaf('messages', a.tabMessages, MessageSquare, canView('messages')),
        hub('voting', L('hubVoting', 'Hlasování & ankety'), Gavel, [
          leaf('voting', a.tabVoting, Gavel, canView('voting')),
          leaf('polls', a.tabPolls, BarChart3, canView('polls')),
        ]),
        hub('governance', L('hubGovernance', 'Schůze & usnesení'), Gavel, [
          leaf('meetings', a.tabMeetings, Users, canView('meetings')),
          leaf('governance', L('subGovernance', 'Usnesení a směrnice'), ShieldCheck, canView('governance')),
        ]),
        // Jedna schránka důvěry: primárně anonymní (šifrovaná, modul schranka_anon), původní
        // ověřovaný formulář jen jako podzáložka pro vyřízení starších / příchozích hlášení.
        hub('trustbox', a.tabTrustbox || 'Schránka důvěry', Inbox, [
          leaf('trustbox_anon', L('subTrustboxAnon', 'Anonymní hlášení'), ShieldCheck, !!permissions.trust_box_handler),
          leaf('trustbox', L('subTrustboxLegacy', 'Původní formulář'), Inbox, superadmin || permissions.trustbox_admin),
        ]),
        hub('feedback', L('hubFeedback', 'Zpětná vazba & moderace'), Shield, [
          leaf('feedback', a.tabFeedback, MessageSquare, canView('feedback')),
          leaf('moderation', a.tabModeration, Shield, canView('moderation')),
        ]),
        leaf('projects', a.tabProjects, FolderKanban, canView('projects')),
        hub('engagement', L('hubEngagement', 'Gamifikace & dovednosti'), Star, [
          leaf('gamification', a.tabGamification, Star, canView('gamification')),
          leaf('badges', a.tabBadges, Star, superadmin),
          leaf('skills', a.tabSkills, Tag, canView('skills')),
        ]),
        leaf('wiki', a.tabWiki, BookOpen, canView('wiki')),
      ],
    },
    {
      title: a.navGroupOps || 'Provoz, finance & moduly',
      items: [
        leaf('budget', a.tabBudget, Wallet, canView('budget')),
        hub('invoices', a.tabInvoices || 'Faktury', FileText, [
          leaf('billing', L('subBilling', 'Vydané faktury'), FileText, canViewFinance),
          leaf('invoices', L('subInvoiceRequests', 'Žádosti o fakturu (vstupenky)'), FileText, canViewFinance),
        ]),
        hub('payments', L('hubPayments', 'Platby & vratky'), Wallet, [
          leaf('payment_settings', a.tabPaymentSettings, Wallet, superadmin),
          leaf('bank_sync', a.tabBankSync, Wallet, canView('payments')),
          leaf('refunds', a.tabRefunds, Wallet, canView('refunds')),
        ]),
        leaf('merch', a.tabMerch, ShoppingBag, canView('merch')),
        hub('inventory', a.tabInventory || 'Majetek a půjčovna', Archive, [
          leaf('inventory', a.tabInventory, Archive, canView('inventory')),
          leaf('assets', L('subAssetsLegacy', 'Starší evidence majetku'), Archive, canView('assets')),
        ]),
        hub('emails', L('hubEmails', 'E-maily & automatizace'), Mail, [
          leaf('email_settings', a.tabEmailSettings, Server, canView('email_settings')),
          leaf('email_templates', a.tabEmailTemplates, Mail, canView('email_settings')),
          leaf('automation', a.tabAutomation, Sparkles, canView('email_settings')),
          leaf('queue', a.tabEmailQueue, Inbox, superadmin),
        ]),
      ],
    },
    {
      title: a.navGroupSecurity || 'Zabezpečení, GDPR & Systém',
      items: [
        leaf('gdpr', a.tabGdpr, ShieldCheck, canView('gdpr')),
        hub('security', L('hubSecurity', 'Zabezpečení účtů'), KeyRound, [
          leaf('account_security', a.tabAccountSecurity, ShieldCheck, true),
          leaf('security_policy', a.tabSecurityPolicy, KeyRound, superadmin),
        ]),
        hub('logs', L('hubLogs', 'Logy & koš'), FileSearch, [
          leaf('logs', a.tabLogs, FileSearch, canView('logs')),
          leaf('trash', a.tabTrash, Archive, canView('trash')),
        ]),
        leaf('pi', a.tabPi, Sparkles, canView('pi')),
        hub('system', L('hubSystem', 'Systém & diagnostika'), Server, [
          leaf('platform', a.tabPlatform, Shield, superadmin),
          leaf('db_health', a.tabDbHealth, Server, superadmin),
          leaf('broken_links', a.tabBrokenLinks, LinkIcon, superadmin),
          leaf('webhooks', a.tabWebhooks, LinkIcon, canView('integrations')),
          leaf('god_mode', a.tabMaintenance, Wrench, superadmin),
        ]),
        leaf('roadmap', a.tabRoadmap, Route, canView('roadmap')),
      ],
    },
  ];

  const OPS_INDEX = 4;
  const seen = new Set<string>();
  const unique = (it: AdminMenuItem) => {
    if (seen.has(it.id)) return false;
    seen.add(it.id);
    return true;
  };
  const finalize = (it: AdminMenuItem): AdminMenuItem => {
    if (!it.subTabs) return { ...it, hiddenModule: moduleHidden(it.id) };
    const subs = it.subTabs
      .filter(unique)
      .map((s) => ({ ...s, visible: !!s.visible, hiddenModule: moduleHidden(s.id) }))
      // Podzáložky aktivních modulů první, ať se hub otevře na funkční obsah.
      .sort((x, y) => Number(!!x.hiddenModule) - Number(!!y.hiddenModule));
    const visibleSubs = subs.filter((s) => s.visible);
    return {
      ...it,
      subTabs: subs,
      visible: visibleSubs.length > 0,
      hiddenModule: visibleSubs.length > 0 && visibleSubs.every((s) => s.hiddenModule),
    };
  };

  const built = groups.map((g) => ({ ...g, items: g.items.filter(unique).map(finalize) }));
  // Položky vypnutých modulů se z běžných sekcí přesouvají na konec sekce „Provoz a moduly“.
  const moved: AdminMenuItem[] = [];
  built.forEach((g, i) => {
    if (i === OPS_INDEX) return;
    g.items = g.items.filter((it) => {
      if (it.visible && it.hiddenModule) {
        moved.push(it);
        return false;
      }
      return true;
    });
  });
  const ops = built[OPS_INDEX];
  ops.items = [...ops.items.filter((it) => !it.hiddenModule), ...ops.items.filter((it) => it.hiddenModule), ...moved];

  return built.filter((g) => g.items.some((it) => it.visible));
}

/** Všechny skutečné (vykreslitelné) záložky: listy + podzáložky hubů, s id položky v sidebaru. */
export function flattenAdminTabs(groups: AdminMenuGroup[]) {
  const out: Array<AdminMenuItem & { parentId: string; groupTitle: string }> = [];
  for (const g of groups) {
    for (const it of g.items) {
      if (it.subTabs) {
        for (const s of it.subTabs) out.push({ ...s, parentId: it.id, groupTitle: g.title, visible: s.visible && it.visible });
      } else {
        out.push({ ...it, parentId: it.id, groupTitle: g.title });
      }
    }
  }
  return out;
}

/** Položka sidebaru, do které záložka patří (sama sebe pro list, hub pro podzáložku). */
export function findAdminMenuItem(groups: AdminMenuGroup[], tabId: string): AdminMenuItem | null {
  for (const g of groups) {
    for (const it of g.items) {
      if (it.id === tabId) return it;
      if (it.subTabs?.some((s) => s.id === tabId)) return it;
    }
  }
  return null;
}

/** Cílová záložka pro klik na položku sidebaru / hash: hub → první viditelná podzáložka. */
export function resolveAdminTabId(groups: AdminMenuGroup[], id: string): string {
  if (!id.startsWith(HUB_PREFIX)) return id;
  const item = findAdminMenuItem(groups, id);
  return item?.subTabs?.find((s) => s.visible)?.id || id;
}
