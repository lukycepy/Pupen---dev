'use client';

import React, { useState, ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { supabase } from '@/lib/supabase';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { UserPlus, Edit3, Trash2, ShieldCheck, X, FileText, ExternalLink, Search, Download } from 'lucide-react';
import { useToast } from '../../../../context/ToastContext';
import ConfirmModal from '@/app/components/ConfirmModal';
import CriticalConfirmDialog from './ui/CriticalConfirmDialog';
import { diffPermissions, RBAC_MODULE_LABELS, type RbacModuleId } from '@/lib/rbac/registry';
import Drawer from '@/app/components/ui/Drawer';
import AdminModuleHeader from './ui/AdminModuleHeader';
import AddressAutocomplete from '@/app/components/AddressAutocomplete';
import { evaluatePassword, passwordScoreLabel } from '@/lib/auth/password-policy';

interface UsersTabProps {
  dict: any;
}

type RoleAssignmentRow = {
  role_id?: string | null;
  assigned_at?: string | null;
  assigned_by_email?: string | null;
  app_roles?:
    | {
        id?: string | null;
        name?: string | null;
        color_hex?: string | null;
      }
    | Array<{
        id?: string | null;
        name?: string | null;
        color_hex?: string | null;
      }>
    | null;
};

const PAGE_SIZE = 60;

export default function UsersTab({ dict }: UsersTabProps) {
  const lang = typeof window !== 'undefined' && window.location.pathname.startsWith('/en') ? 'en' : 'cs';
  const modules = [
    { id: 'events', label: dict.admin?.navEvents || 'Akce' },
    { id: 'news', label: dict.admin?.navNews || 'Novinky' },
    { id: 'messages', label: dict.admin?.tabMessages || 'Zprávy' },
    { id: 'partners', label: dict.admin?.navPartners || 'Partneři' },
    { id: 'banners', label: dict.admin?.tabBanners || 'Bannery' },
    { id: 'faq', label: dict.admin?.navFaq || 'FAQ' },
    { id: 'feedback', label: dict.admin?.tabFeedback || 'Feedback' },
    { id: 'apps', label: dict.admin?.tabApplications || 'Přihlášky' },
    { id: 'budget', label: dict.admin?.tabBudget || 'Účetnictví' },
    { id: 'assets', label: dict.admin?.navAssets || 'Majetek' },
    { id: 'documents', label: dict.admin?.navDocs || 'Dokumenty' },
    { id: 'guide', label: dict.admin?.navGuide || 'Průvodce' },
    { id: 'hunts', label: dict.admin?.navHunts || 'Bojovky' },
    { id: 'map', label: dict.admin?.navMap || 'Mapa' },
    { id: 'meetings', label: dict.admin?.navMeetings || 'Schůze' },
    { id: 'governance', label: dict.admin?.tabGovernance || 'Governance' },
    { id: 'polls', label: dict.admin?.navPolls || 'Ankety' },
    { id: 'quizzes', label: dict.admin?.navQuizzes || 'Kvízy' },
    { id: 'jobs', label: dict.admin?.navJobs || 'Práce' },
    { id: 'schedule', label: dict.admin?.navSchedule || 'Rozvrh' },
    { id: 'hours', label: dict.admin?.navHours || 'Otevírací doba' },
    { id: 'discounts', label: dict.admin?.navDiscounts || 'Slevy' },
    { id: 'qr', label: dict.admin?.navQr || 'QR' },
    { id: 'archive', label: dict.admin?.navArchive || 'Archiv' },
    { id: 'gallery', label: dict.admin?.tabGallery || 'Galerie' },
    { id: 'logs', label: dict.admin?.navLogs || 'Logy' },
    { id: 'analytics', label: dict.admin?.tabAnalytics || 'Analytika' },
    { id: 'projects', label: dict.admin?.tabProjects || 'Projekty' },
    { id: 'moderation', label: dict.admin?.tabModeration || 'Moderace' },
    { id: 'refunds', label: dict.admin?.tabRefunds || 'Refundy' },
    { id: 'ticket_security', label: dict.admin?.tabTicketSecurity || 'Anti-fraud' },
    { id: 'blog_mod', label: dict.admin?.tabBlog || 'Moderace blogu' },
    { id: 'og_preview', label: dict.admin?.tabOgPreview || 'OG Preview' },
    { id: 'member_portal', label: dict.nav?.memberPortal || 'Členský portál' },
    { id: 'reviews', label: dict.admin?.tabReviews || 'Recenze' },
    { id: 'books', label: dict.admin?.navBooks || 'Knihy' },
    { id: 'newsletter', label: 'Newsletter' },
    { id: 'email_settings', label: 'E-mail Nastavení' },
    { id: 'links', label: lang === 'en' ? 'Link shortener' : 'Zkracovač odkazů' },
    { id: 'voting', label: dict.admin?.tabVoting || 'Hlasování' },
    { id: 'payments', label: dict.admin?.tabBankSync || 'Banka' },
    { id: 'shifts', label: dict.admin?.tabShifts || 'Směny' },
    { id: 'roadmap', label: dict.admin?.tabRoadmap || 'Roadmapa' },
    { id: 'merch', label: dict.admin?.tabMerch || 'Merch' },
    { id: 'gamification', label: dict.admin?.tabGamification || 'Body a odměny' },
    { id: 'skills', label: dict.admin?.tabSkills || 'Skill Matrix' },
    { id: 'wiki', label: dict.admin?.tabWiki || 'Wiki' },
    { id: 'canteen', label: dict.admin?.tabCanteen || 'Menu menzy' },
    { id: 'tutoring', label: dict.admin?.tabTutoring || 'Doučování' },
    { id: 'event_live', label: dict.admin?.tabEventLive || 'Živé akce' },
    { id: 'ball', label: dict.admin?.tabBall || 'Ples' },
    { id: 'mentoring', label: dict.admin?.tabMentoring || 'Patroni' },
    { id: 'editorial', label: dict.admin?.tabEditorial || 'Redakční kalendář' },
    { id: 'integrations', label: dict.admin?.tabWebhooks || 'Integrace' },
    { id: 'inventory', label: dict.admin?.tabInventory || 'Majetek' },
    { id: 'archive_docs', label: dict.admin?.tabArchiveDocs || 'Archiv dokumentů' },
    { id: 'reports', label: dict.admin?.tabReports || 'Přehledy & reporty' },
    { id: 'pr', label: dict.admin?.tabPr || 'PR & média' },
    { id: 'gdpr', label: dict.admin?.tabGdpr || 'GDPR' },
    { id: 'trash', label: dict.admin?.tabTrash || 'Koš' },
    { id: 'pdf_branding', label: dict.admin?.tabPdfBranding || 'Razítko a podpis' },
    { id: 'pi', label: dict.admin?.tabPi || 'Pupen Inteligence' },
  ];
  const permsSchema: any = {};
  modules.forEach(m => {
    permsSchema[`can_view_${m.id}`] = z.boolean();
    permsSchema[`can_edit_${m.id}`] = z.boolean();
  });

  const userSchema = z.object({
    email: z.string().email(dict.admin.validation.email),
    password: z.string().optional(),
    first_name: z.string().min(1, dict.admin.validation.required),
    last_name: z.string().min(1, dict.admin.validation.required),
    is_admin: z.boolean().default(false),
    is_member: z.boolean().default(false),
    member_since: z.string().optional(),
    member_expires_at: z.string().optional(),
    application_scan_url: z.string().optional(),
    phone: z.string().optional(),
    address: z.string().optional(),
    date_of_birth: z.string().optional(),
    application_received_at: z.string().optional(),
    notes_internal: z.string().optional(),
    ...permsSchema,
    // Zpětná kompatibilita
    can_manage_admins: z.boolean().optional(),
    trustbox_admin: z.boolean().optional(),
    trust_box_handler: z.boolean().optional(),
  });

  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const [editingAdmin, setEditingAdmin] = useState<any>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalConfig, setModalConfig] = useState<{ title: string; message: string; onConfirm: () => void }>({
    title: '',
    message: '',
    onConfirm: () => {}
  });
  const [bulkText, setBulkText] = useState('');
  const [bulkDefaultRole, setBulkDefaultRole] = useState<'member' | 'admin'>('member');
  const [scanFile, setScanFile] = useState<File | null>(null);
  const [scanDoc, setScanDoc] = useState<any>(null);
  const [scanBusy, setScanBusy] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [sendingPassword, setSendingPassword] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'admin' | 'member' | 'other'>('all');
  const [sortConfig, setSortConfig] = useState<{ col: string; asc: boolean }>({ col: 'last_name', asc: true });
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [revokingSessions, setRevokingSessions] = useState(false);
  const [loginAliases, setLoginAliases] = useState<string[]>([]);
  const [aliasInput, setAliasInput] = useState('');
  const [roleAssignments, setRoleAssignments] = useState<RoleAssignmentRow[]>([]);

  const normalizeEmail = (value: string) => String(value || '').trim().toLowerCase();
  const addAlias = () => {
    const email = normalizeEmail(aliasInput);
    const primary = normalizeEmail(String(watch('email') || editingAdmin?.email || ''));
    if (!email || !email.includes('@')) {
      showToast('Zadejte platný alias e-mail.', 'error');
      return;
    }
    if (email === primary) {
      showToast('Primární e-mail se mezi aliasy nepřidává.', 'error');
      return;
    }
    if (loginAliases.includes(email)) {
      showToast('Tento alias už je přidaný.', 'error');
      return;
    }
    setLoginAliases((prev) => [...prev, email]);
    setAliasInput('');
  };
  const removeAlias = (email: string) => {
    setLoginAliases((prev) => prev.filter((item) => item !== email));
  };
  const getRoleAssignmentMeta = (assignment: RoleAssignmentRow) => {
    const role = Array.isArray(assignment.app_roles) ? assignment.app_roles[0] : assignment.app_roles;
    const roleName = String(role?.name || assignment.role_id || '').trim();
    const assignedAt = assignment.assigned_at ? new Date(assignment.assigned_at) : null;
    const assignedAtLabel =
      assignedAt && !Number.isNaN(assignedAt.getTime())
        ? assignedAt.toLocaleDateString(lang === 'en' ? 'en-GB' : 'cs-CZ')
        : '';

    return {
      roleName,
      assignedAtLabel,
      assignedByEmail: String(assignment.assigned_by_email || '').trim(),
    };
  };

  const sendResetLink = async (email: string) => {
    setSendingReset(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) throw new Error('Unauthorized');
      const res = await fetch('/api/admin/users/send-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ email }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'Chyba');
      showToast('Odesláno', 'success');
    } catch (e: any) {
      showToast(e?.message || 'Chyba', 'error');
    } finally {
      setSendingReset(false);
    }
  };

  const revokeAllSessions = async (userId: string) => {
    setRevokingSessions(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) throw new Error('Unauthorized');
      const res = await fetch(`/api/admin/users/${userId}/revoke-sessions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'Chyba');
      showToast('Sessions revokovány', 'success');
    } catch (e: any) {
      showToast(e?.message || 'Chyba', 'error');
    } finally {
      setRevokingSessions(false);
    }
  };

  const parseBulkUsers = (text: string) => {
    const lines = String(text || '')
      .split(/\r?\n/g)
      .map(l => l.trim())
      .filter(Boolean);

    const out: any[] = [];
    for (const line of lines) {
      const parts = line.includes(';') ? line.split(';') : line.includes(',') ? line.split(',') : line.split(/\s+/g);
      const email = String(parts[0] || '').trim().toLowerCase();
      if (!email || !email.includes('@')) continue;
      const first_name = String(parts[1] || '').trim();
      const last_name = String(parts[2] || '').trim();
      const roleRaw = String(parts[3] || '').trim().toLowerCase();
      const role = roleRaw === 'admin' || roleRaw === 'a' ? 'admin' : roleRaw === 'member' || roleRaw === 'm' ? 'member' : bulkDefaultRole;

      out.push({
        email,
        first_name: first_name || null,
        last_name: last_name || null,
        is_admin: role === 'admin',
        is_member: role === 'member' ? true : false,
        send_password: true,
      });
    }
    return out;
  };

  const usersQuery = useInfiniteQuery({
    queryKey: ['users_paged', roleFilter, searchQuery, sortConfig.col, sortConfig.asc],
    queryFn: async ({ pageParam }) => {
      const from = typeof pageParam === 'number' ? pageParam : 0;
      const to = from + PAGE_SIZE - 1;
      let q = supabase.from('profiles').select('id,email,first_name,last_name,is_admin,is_member,can_manage_admins,created_at');
      
      if (roleFilter === 'admin') q = q.eq('is_admin', true);
      else if (roleFilter === 'member') q = q.eq('is_member', true).eq('is_admin', false);
      else if (roleFilter === 'other') q = q.eq('is_member', false).eq('is_admin', false);

      if (searchQuery) {
        q = q.or(`email.ilike.%${searchQuery}%,first_name.ilike.%${searchQuery}%,last_name.ilike.%${searchQuery}%`);
      }

      const res = await q.order(sortConfig.col, { ascending: sortConfig.asc }).range(from, to);
      if (res.error) throw res.error;
      const items = res.data || [];
      return { items, nextFrom: items.length === PAGE_SIZE ? to + 1 : null };
    },
    initialPageParam: 0,
    getNextPageParam: (lastPage) => lastPage.nextFrom,
  });

  const allUsers = (usersQuery.data?.pages || []).flatMap((p) => p.items);

  const defaultPerms: any = {};
  modules.forEach(m => {
    defaultPerms[`can_view_${m.id}`] = false;
    defaultPerms[`can_edit_${m.id}`] = false;
  });

  const { register, handleSubmit, reset, formState: { errors }, setValue, watch } = useForm<any>({
    resolver: zodResolver(userSchema),
    defaultValues: {
      first_name: '',
      last_name: '',
      email: '',
      password: '',
      is_admin: false,
      is_member: false,
      can_manage_admins: false,
      trustbox_admin: false,
      ...defaultPerms
    }
  });

  const passwordValue = watch('password');
  const addressValue = watch('address') || '';
  const emailValue = watch('email') || '';

  const sendNewPasswordNow = handleSubmit(async (data: any) => {
    if (!editingAdmin) return;
    const pwd = String(data?.password || '');
    if (!pwd) {
      showToast('Zadejte nové heslo', 'error');
      return;
    }
    setSendingPassword(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) throw new Error('Unauthorized');

      const patchRes = await fetch(`/api/admin/users/${editingAdmin.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ password: pwd }),
      });
      const patchJson = await patchRes.json().catch(() => ({}));
      if (!patchRes.ok) throw new Error(patchJson?.error || 'Chyba');

      const sendRes = await fetch('/api/admin/send-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ email: String(editingAdmin.email || ''), password: pwd, firstName: String(data?.first_name || '') }),
      });
      const sendJson = await sendRes.json().catch(() => ({}));
      if (!sendRes.ok) throw new Error(sendJson?.error || 'Chyba');

      showToast('Odesláno', 'success');
      setValue('password', '');
    } catch (e: any) {
      showToast(e?.message || 'Chyba', 'error');
    } finally {
      setSendingPassword(false);
    }
  });

  const saveMutation = useMutation({
    mutationFn: async (data: any) => {
      // 1. Příprava payloadu pro tabulku 'profiles'
      const profilePayload: any = {
        first_name: data.first_name,
        last_name: data.last_name,
        is_admin: !!data.is_admin,
        is_member: !!data.is_member,
        member_since: data.member_since || null,
      member_expires_at: data.member_expires_at || null,
        can_manage_admins: !!data.can_manage_admins,
        ...modules.reduce((acc: any, mod) => ({
          ...acc,
          [`can_view_${mod.id}`]: !!data[`can_view_${mod.id}`],
          [`can_edit_${mod.id}`]: !!data[`can_edit_${mod.id}`],
        }), {}),
      };

      const prevExp = editingAdmin?.member_expires_at ? String(editingAdmin.member_expires_at).slice(0, 10) : '';
      const nextExp = data.member_expires_at ? String(data.member_expires_at).slice(0, 10) : '';
      if (nextExp !== prevExp) {
        profilePayload.member_expiry_notice_stage = null;
        profilePayload.member_expiry_notice_at = null;
      }

      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) throw new Error('Unauthorized');

      if (editingAdmin) {
        const res = await fetch(`/api/admin/users/${editingAdmin.id}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            ...profilePayload,
            password: data.password || '',
            login_aliases: loginAliases,
            confirmCritical: data.__confirmCritical === true,
          }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error || 'Chyba');

        try {
          const shouldBeTrustbox = data.trustbox_admin === true;
          if (shouldBeTrustbox) {
            await fetch('/api/admin/trustbox/admins', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
              body: JSON.stringify({ userId: editingAdmin.id, canViewPii: false }),
            });
          } else {
            await fetch(`/api/admin/trustbox/admins/${editingAdmin.id}`, {
              method: 'DELETE',
              headers: { Authorization: `Bearer ${token}` },
            });
          }
        } catch {}

        // Pověřená osoba anonymní schránky (trust_box_handler, max. 2) – limit hlídá server i DB.
        if ((data.trust_box_handler === true) !== (editingAdmin.__trust_box_handler === true)) {
          const hr = await fetch('/api/admin/trustbox-anon/handlers', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ userId: editingAdmin.id, enabled: data.trust_box_handler === true }),
          });
          if (!hr.ok) {
            const hj = await hr.json().catch(() => ({}));
            throw new Error(hj?.error === 'TRUST_BOX_HANDLER_LIMIT' ? (dict.anonTrustBoxAdmin?.handlerLimit || 'Limit 2 pověřených osob je vyčerpán.') : String(hj?.error || 'Chyba'));
          }
        }

        const adminProfilePayload: any = {
          member_id: editingAdmin.id,
          updated_at: new Date().toISOString(),
          phone: data.phone?.trim() || null,
          address: data.address?.trim() || null,
          date_of_birth: data.date_of_birth ? String(data.date_of_birth) : null,
          application_received_at: data.application_received_at ? new Date(String(data.application_received_at)).toISOString() : null,
          notes_internal: data.notes_internal?.trim() || null,
        };
        const { error: apErr } = await supabase.from('member_admin_profile').upsert([adminProfilePayload], { onConflict: 'member_id' });
        if (apErr) throw apErr;
      } else {
        const res = await fetch('/api/admin/users', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ ...profilePayload, email: data.email, password: data.password || '', send_password: true, login_aliases: loginAliases }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error || 'Chyba');
        return json as { passwordSent?: boolean; passwordQueued?: boolean; passwordError?: string | null };
      }
      return null;
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['users_paged'] });
      // Akce zapisuje do admin_logs / email_send_queue → záložky Logy a E-mail fronta musí ukázat čerstvá data.
      queryClient.invalidateQueries({ queryKey: ['logs'] });
      queryClient.invalidateQueries({ queryKey: ['admin_queue'] });
      queryClient.invalidateQueries({ queryKey: ['admin_queue_summary'] });
      handleCancel();
      showToast(dict.admin.alertAdminSuccess, 'success');
      if (result?.passwordQueued) {
        showToast(dict.admin.passwordQueuedToast, 'warning');
      } else if (result && result.passwordSent === false && result.passwordError) {
        showToast(String(dict.admin.passwordSendFailedToast).replace('{error}', result.passwordError), 'error');
      }
    },
    onError: (err: any) => {
      showToast(err.message, 'error');
    }
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) throw new Error('Unauthorized');
      const res = await fetch(`/api/admin/users/${id}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Chyba');
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['users_paged'] });
      showToast(dict.admin.confirmDeleteSuccess || 'Smazáno', 'success');
      setModalOpen(false);
    },
    onError: (err: any) => {
      showToast(err.message, 'error');
    }
  });

  const bulkMutation = useMutation({
    mutationFn: async (payload: { users: any[] }) => {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) throw new Error('Unauthorized');
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Chyba');
      return json;
    },
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ['users_paged'] });
      const results = Array.isArray(data?.results) ? data.results : [];
      const okCount = results.filter((r: any) => r?.ok).length;
      const errCount = results.length - okCount;
      showToast(`Hromadně přidáno/aktualizováno: ${okCount}${errCount ? `, chyby: ${errCount}` : ''}`, errCount ? 'info' : 'success');
      setBulkText('');
    },
    onError: (err: any) => {
      showToast(err?.message || 'Chyba', 'error');
    },
  });

  const bulkDeleteMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) throw new Error('Unauthorized');
      
      const res = await fetch('/api/admin/users/bulk-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ ids })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'Chyba smazání');
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['users_paged'] });
      setSelectedIds([]);
      showToast('Vybraní uživatelé smazáni', 'success');
      setModalOpen(false);
    },
    onError: (err: any) => showToast(err.message, 'error')
  });

  const [permConfirm, setPermConfirm] = useState<{ data: any; added: string[]; removed: string[]; critical: string[] } | null>(null);

  const permKeyLabel = (k: string) => {
    if (k === 'can_manage_admins') return 'SuperAdmin';
    if (k === 'is_admin') return 'Admin';
    if (k === 'is_member') return lang === 'en' ? 'Member' : 'Člen';
    const m = /^can_(view|edit)_(.+)$/.exec(k);
    if (!m) return k;
    const mod = m[2];
    const reg = (RBAC_MODULE_LABELS as Record<string, { cs: string; en: string }>)[mod as RbacModuleId];
    const name = reg ? reg[lang === 'en' ? 'en' : 'cs'] : modules.find((x) => x.id === mod)?.label || mod;
    const kind = m[1] === 'edit' ? (lang === 'en' ? 'edit' : 'upravovat') : lang === 'en' ? 'view' : 'číst';
    return `${name}: ${kind}`;
  };

  const onSubmit = (data: any) => {
    // U existujícího uživatele nejdřív ukázat přehled změn oprávnění (diff).
    if (editingAdmin) {
      const keys = ['is_admin', 'is_member', 'can_manage_admins', ...modules.flatMap((m) => [`can_view_${m.id}`, `can_edit_${m.id}`])];
      const before: Record<string, boolean> = {};
      const after: Record<string, boolean> = {};
      for (const k of keys) {
        before[k] = editingAdmin[k] === true;
        after[k] = !!data[k];
      }
      const d = diffPermissions(before, after);
      if (d.changed) {
        setPermConfirm({ data, added: d.added, removed: d.removed, critical: d.critical });
        return;
      }
    }
    saveMutation.mutate(data);
  };

  const uploadScan = async () => {
    if (!editingAdmin?.id) throw new Error('Nejdřív vyber člena.');
    if (!scanFile) throw new Error('Vyber soubor.');
    setScanBusy(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      const userId = sessionData.session?.user?.id || null;
      if (!token) throw new Error('Unauthorized');

      const safeName = scanFile.name.replace(/[^\w.\-]+/g, '_');
      const path = `applications/${editingAdmin.id}/${Date.now()}-${safeName}`;
      const form = new FormData();
      form.set('file', scanFile);
      form.set('bucket', 'member_applications');
      form.set('path', path);

      const res = await fetch('/api/admin/upload', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'Chyba');

      const docRow: any = {
        member_id: editingAdmin.id,
        kind: 'application_scan',
        bucket: String(json.bucket || 'member_applications'),
        path: String(json.path || path),
        original_name: scanFile.name,
        mime: scanFile.type || null,
        size_bytes: typeof scanFile.size === 'number' ? scanFile.size : null,
        uploaded_by: userId,
        updated_at: new Date().toISOString(),
      };

      const { data: up, error } = await supabase.from('member_documents').upsert([docRow], { onConflict: 'member_id,kind' }).select('*').maybeSingle();
      if (error) throw error;
      setScanDoc(up || docRow);
      setScanFile(null);
      showToast('Sken uložen', 'success');
    } finally {
      setScanBusy(false);
    }
  };

  const openScan = async () => {
    if (!scanDoc?.bucket || !scanDoc?.path) return;
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    if (!token) throw new Error('Unauthorized');
    const res = await fetch('/api/admin/storage/signed-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ bucket: scanDoc.bucket, path: scanDoc.path, expiresIn: 300 }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json?.error || 'Chyba');
    const url = String(json?.signedUrl || '');
    if (!url) throw new Error('Chybí URL');
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleEdit = async (adm: any) => {
    let full = adm;
    let nextAliases: string[] = [];
    let nextRoleAssignments: any[] = [];
    try {
      if (adm?.id && adm?.can_view_events === undefined) {
        const res = await supabase.from('profiles').select('*').eq('id', adm.id).single();
        if (res.error) throw res.error;
        full = res.data;
      }
    } catch (e: any) {
      showToast(e?.message || 'Chyba', 'error');
      return;
    }

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (token && adm?.id) {
        const extraRes = await fetch(`/api/admin/users/${adm.id}`, { headers: { Authorization: `Bearer ${token}` } });
        const extraJson = await extraRes.json().catch(() => ({}));
        if (!extraRes.ok) throw new Error(extraJson?.error || 'Chyba');
        if (extraJson?.profile && typeof extraJson.profile === 'object') {
          full = { ...full, ...extraJson.profile };
        }
        nextAliases = Array.isArray(extraJson?.loginAliases) ? extraJson.loginAliases.map((item: any) => String(item).trim().toLowerCase()).filter(Boolean) : [];
        nextRoleAssignments = Array.isArray(extraJson?.roleAssignments) ? extraJson.roleAssignments : [];
      }
    } catch (e: any) {
      showToast(e?.message || 'Chyba načtení aliasů', 'error');
      return;
    }

    setEditingAdmin(full);
    setFormOpen(true);
    setLoginAliases(nextAliases);
    setAliasInput('');
    setRoleAssignments(nextRoleAssignments);
    let trustboxAdmin = false;
    try {
      const tb = await supabase.from('trust_box_admins').select('user_id').eq('user_id', full.id).maybeSingle();
      trustboxAdmin = !!tb.data?.user_id;
    } catch {}
    let trustBoxHandler = false;
    try {
      const { data: sd } = await supabase.auth.getSession();
      const hr = await fetch('/api/admin/trustbox-anon/handlers', { headers: { Authorization: `Bearer ${sd.session?.access_token || ''}` } });
      const hj = await hr.json().catch(() => ({}));
      trustBoxHandler = Array.isArray(hj?.handlers) && hj.handlers.some((h: any) => h.user_id === full.id);
    } catch {}
    full.__trust_box_handler = trustBoxHandler;
    const resetData: any = {
      email: full.email,
      first_name: full.first_name || '',
      last_name: full.last_name || '',
      is_admin: full.is_admin || false,
      is_member: full.is_member || false,
      member_since: full.member_since || '',
      member_expires_at: full.member_expires_at || '',
      application_scan_url: full.application_scan_url || '',
      phone: '',
      address: '',
      date_of_birth: '',
      application_received_at: '',
      notes_internal: '',
      can_manage_admins: full.can_manage_admins || false,
      trustbox_admin: trustboxAdmin,
      trust_box_handler: trustBoxHandler,
    };
    
    modules.forEach(m => {
      resetData[`can_view_${m.id}`] = full[`can_view_${m.id}`] || false;
      resetData[`can_edit_${m.id}`] = full[`can_edit_${m.id}`] || false;
    });

    reset(resetData);

    try {
      const ap = await supabase.from('member_admin_profile').select('*').eq('member_id', full.id).maybeSingle();
      if (ap.data) {
        const toLocalDateTime = (iso: string) => {
          const d = new Date(iso);
          if (Number.isNaN(d.getTime())) return '';
          const pad = (n: number) => String(n).padStart(2, '0');
          return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
        };
        setValue('phone', ap.data.phone || '', { shouldDirty: false });
        setValue('address', ap.data.address || '', { shouldDirty: false });
        setValue('date_of_birth', ap.data.date_of_birth || '', { shouldDirty: false });
        setValue('application_received_at', ap.data.application_received_at ? toLocalDateTime(ap.data.application_received_at) : '', { shouldDirty: false });
        setValue('notes_internal', ap.data.notes_internal || '', { shouldDirty: false });
      }

      const doc = await supabase
        .from('member_documents')
        .select('*')
        .eq('member_id', full.id)
        .eq('kind', 'application_scan')
        .maybeSingle();
      setScanDoc(doc.data || null);
      setScanFile(null);
    } catch {
      setScanDoc(null);
      setScanFile(null);
    }
  };

  const handleCancel = () => {
    setEditingAdmin(null);
    setFormOpen(false);
    setLoginAliases([]);
    setAliasInput('');
    setRoleAssignments([]);
    setScanDoc(null);
    setScanFile(null);
    reset();
  };

  const handleBulkDelete = () => {
    setModalConfig({
      title: 'Smazat vybrané uživatele?',
      message: `Opravdu chcete smazat ${selectedIds.length} uživatelů? Tato akce je nevratná.`,
      onConfirm: () => bulkDeleteMutation.mutate(selectedIds)
    });
    setModalOpen(true);
  };

  const deleteItem = (id: string) => {
    setModalConfig({
      title: dict.admin.confirmDeleteAdmin || 'Smazat uživatele?',
      message: dict.admin.confirmDeleteAdminMessage || 'Opravdu chcete smazat tohoto uživatele? Tato operace je nevratná.',
      onConfirm: () => deleteMutation.mutate(id)
    });
    setModalOpen(true);
  };

  const exportOutlookContacts = async (format: 'csv' | 'vcf') => {
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error('Unauthorized');
      const res = await fetch(`/api/admin/users/export?format=${encodeURIComponent(format)}&scope=active`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json?.error || 'Chyba exportu');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.setAttribute('href', url);
      link.setAttribute('download', format === 'vcf' ? 'pupen-contacts.vcf' : 'pupen-contacts-outlook.csv');
      link.click();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      showToast(e?.message || 'Chyba', 'error');
    }
  };

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <AdminModuleHeader
        title={dict.admin.tabUsers || 'Uživatelé a správa'}
        description="Správa administrátorů, členů a jejich oprávnění"
        actions={
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-2 px-4 py-2 bg-stone-50 rounded-xl border border-stone-100">
              <ShieldCheck size={16} className="text-green-600" />
              <span className="text-[10px] font-black uppercase tracking-widest text-stone-500">
                {allUsers.length}{usersQuery.hasNextPage ? '+' : ''} uživatelů
              </span>
            </div>
            <button
              type="button"
              onClick={() => exportOutlookContacts('csv')}
              className="inline-flex items-center gap-2 px-4 py-2 bg-stone-900 text-white rounded-xl font-black uppercase tracking-widest text-[10px] hover:bg-stone-800 transition"
              title="Export kontaktů pro Outlook (CSV)"
            >
              <Download size={14} />
              Outlook CSV
            </button>
            <button
              type="button"
              onClick={() => exportOutlookContacts('vcf')}
              className="inline-flex items-center gap-2 px-4 py-2 bg-white text-stone-700 rounded-xl font-black uppercase tracking-widest text-[10px] border border-stone-200 hover:bg-stone-50 transition"
              title="Export kontaktů (VCF)"
            >
              <Download size={14} />
              VCF
            </button>
          </div>
        }
      />

      <div className="space-y-8">
        {/* FORM SECTION */}
        <Drawer
          open={formOpen}
          onClose={handleCancel}
          side="right"
          overlayClassName="fixed inset-0 z-[9000] flex"
          panelClassName="relative h-full w-[1080px] max-w-[96vw] overflow-y-auto border-l-2 border-black bg-white p-6 sm:p-8 dark:border-white dark:bg-black"
        >
          <div className="flex items-center justify-between mb-8">
            <h2 className="text-xl font-black text-black dark:text-white flex items-center gap-3">
              <div className="p-2 bg-green-50 text-green-600 rounded-lg dark:bg-green-950 dark:text-green-400">
                {editingAdmin ? <Edit3 size={20} /> : <UserPlus size={20} />} 
              </div>
              {editingAdmin ? dict.admin.editUser : dict.admin.addUser}
            </h2>
            <button
              type="button"
              onClick={handleCancel}
              className="inline-flex items-center gap-2 rounded-2xl border-2 border-black bg-white px-4 py-3 font-bold text-black transition hover:border-green-600 hover:bg-green-50 hover:text-green-600 dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500 dark:hover:bg-green-950 dark:hover:text-green-500"
            >
              <X size={16} /> {dict.admin.btnCancel || 'Zavřít'}
            </button>
          </div>

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-widest text-stone-400 px-1">{dict.admin.labelFirstName || 'Jméno'}</label>
                <input {...register('first_name')} type="text" className={`w-full border-none p-4 rounded-2xl outline-none ring-1 ring-stone-100 focus:ring-2 focus:ring-green-500 bg-stone-50/50 font-bold text-stone-700 transition ${errors.first_name ? 'ring-red-500' : ''}`} />
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-widest text-stone-400 px-1">{dict.admin.labelLastName || 'Příjmení'}</label>
                <input {...register('last_name')} type="text" className={`w-full border-none p-4 rounded-2xl outline-none ring-1 ring-stone-100 focus:ring-2 focus:ring-green-500 bg-stone-50/50 font-bold text-stone-700 transition ${errors.last_name ? 'ring-red-500' : ''}`} />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-black uppercase tracking-widest text-stone-400 px-1">{dict.admin.email}</label>
              <input {...register('email')} type="email" className={`w-full border-none p-4 rounded-2xl outline-none ring-1 ring-stone-100 focus:ring-2 focus:ring-green-500 bg-stone-50/50 font-bold text-stone-700 transition ${errors.email ? 'ring-red-500' : ''}`} />
            </div>

            <div className="rounded-[2rem] border border-stone-100 bg-stone-50/60 p-5 space-y-4">
              <div className="space-y-1">
                <div className="text-[10px] font-black uppercase tracking-widest text-stone-400">Přihlašovací e-maily</div>
                <p className="text-xs font-medium text-stone-500">
                  Uživatel se může přihlásit přes primární e-mail i aliasy níže. Alias se při přihlášení přeloží na hlavní účet.
                </p>
              </div>
              <div className="flex flex-col gap-3 sm:flex-row">
                <input
                  type="email"
                  value={aliasInput}
                  onChange={(e) => setAliasInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addAlias();
                    }
                  }}
                  placeholder="alias@email.cz"
                  className="flex-1 rounded-2xl border border-stone-200 bg-white px-4 py-3 font-bold text-stone-700 outline-none transition focus:ring-2 focus:ring-green-500"
                />
                <button
                  type="button"
                  onClick={addAlias}
                  className="rounded-2xl border border-black bg-white px-5 py-3 text-[10px] font-black uppercase tracking-widest text-black transition hover:border-green-600 hover:bg-green-50 hover:text-green-600"
                >
                  Přidat alias
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                <span className="inline-flex items-center rounded-full border border-green-600 bg-green-50 px-3 py-1 text-[10px] font-black uppercase tracking-widest text-green-700">
                  Primární: {String(watch('email') || editingAdmin?.email || '').trim() || 'nenastaveno'}
                </span>
                {loginAliases.map((alias) => (
                  <span
                    key={alias}
                    className="inline-flex items-center gap-2 rounded-full border border-stone-200 bg-white px-3 py-1 text-[10px] font-black uppercase tracking-widest text-stone-700"
                  >
                    {alias}
                    <button
                      type="button"
                      onClick={() => removeAlias(alias)}
                      className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-stone-200 text-stone-500 transition hover:border-red-300 hover:text-red-600"
                      aria-label={`Odebrat alias ${alias}`}
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
                {loginAliases.length === 0 ? (
                  <span className="text-xs font-medium text-stone-400">Zatím bez aliasů.</span>
                ) : null}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-black uppercase tracking-widest text-stone-400 px-1">{dict.admin.labelPassword || 'Heslo'}</label>
              <input {...register('password')} type="password" placeholder="••••••••" className="w-full border-none p-4 rounded-2xl outline-none ring-1 ring-stone-100 focus:ring-2 focus:ring-green-500 bg-stone-50/50 font-bold text-stone-700 transition" />
              {passwordValue ? (
                <div className="pt-2">
                  {(() => {
                    const r = evaluatePassword(String(passwordValue || ''), { email: String(emailValue || '') });
                    const score = r.score;
                    const label = passwordScoreLabel(score, lang);
                    const pct = (score / 4) * 100;
                    const bar = score <= 1 ? 'bg-red-500' : score === 2 ? 'bg-amber-500' : score === 3 ? 'bg-green-500' : 'bg-green-600';
                    return (
                      <>
                        <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-widest text-stone-400 px-1">
                          <span>{dict.admin.users.passwordStrength}</span>
                          <span className="text-stone-500">{label}</span>
                        </div>
                        <div className="mt-2 h-2 bg-stone-200 rounded-full overflow-hidden">
                          <div className={`h-2 ${bar}`} style={{ width: `${pct}%` }} />
                        </div>
                        <div className={`mt-2 text-[10px] font-bold px-1 ${r.ok ? 'text-stone-500' : 'text-red-600'}`}>
                          {dict.admin.users.passwordMinChars}
                        </div>
                      </>
                    );
                  })()}
                </div>
              ) : null}
              <p className="text-[9px] text-stone-400 italic px-1">{editingAdmin ? 'Nechte prázdné pro zachování stávajícího hesla.' : 'Nechte prázdné pro automatické vygenerování.'}</p>
              {editingAdmin && (
                <div className="grid sm:grid-cols-2 gap-3 mt-3">
                  <button
                    type="button"
                    disabled={sendingReset}
                    onClick={() => sendResetLink(String(editingAdmin?.email || ''))}
                    className="w-full bg-white text-stone-700 py-4 rounded-2xl font-black uppercase tracking-widest text-[10px] border border-stone-200 hover:bg-stone-50 transition disabled:opacity-50"
                  >
                    {sendingReset ? 'Odesílám...' : 'Poslat reset odkaz'}
                  </button>
                  <button
                    type="button"
                    disabled={sendingPassword || !passwordValue}
                    onClick={sendNewPasswordNow}
                    className="w-full bg-stone-900 text-white py-4 rounded-2xl font-black uppercase tracking-widest text-[10px] hover:bg-green-600 transition disabled:opacity-50"
                  >
                    {sendingPassword ? 'Odesílám...' : 'Poslat nové heslo'}
                  </button>
                </div>
              )}
              {editingAdmin && (
                <div className="mt-3">
                  <button
                    type="button"
                    disabled={revokingSessions}
                    onClick={() => revokeAllSessions(String(editingAdmin?.id || ''))}
                    className="w-full bg-white text-stone-700 py-4 rounded-2xl font-black uppercase tracking-widest text-[10px] border border-stone-200 hover:bg-stone-50 transition disabled:opacity-50"
                  >
                    {revokingSessions ? 'Provádím...' : 'Odhlásit ze všech zařízení'}
                  </button>
                </div>
              )}
            </div>

            {editingAdmin && (
              <div className="pt-6 border-t border-stone-100 space-y-6">
                <div className="flex items-center gap-3 text-stone-900">
                  <FileText size={20} className="text-green-600" />
                  <h3 className="text-sm font-black uppercase tracking-widest">Přihláška (scan) + doplnění</h3>
                </div>

                <div className="space-y-3">
                  <div className="border-2 border-dashed border-stone-200 rounded-[2rem] p-6 text-center relative hover:border-green-400 hover:bg-green-50/30 transition-all">
                    <input
                      type="file"
                      accept="application/pdf,image/*"
                      onChange={(e) => setScanFile(e.target.files?.[0] || null)}
                      className="absolute inset-0 opacity-0 cursor-pointer"
                    />
                    <div className="text-stone-600 font-bold">
                      {scanFile ? scanFile.name : 'Klikni pro výběr PDF/JPG/PNG'}
                    </div>
                    <div className="text-[10px] text-stone-400 font-medium mt-1">Soubor se uloží jen pro superadminy</div>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      disabled={!scanFile || scanBusy}
                      onClick={async () => {
                        try {
                          await uploadScan();
                        } catch (e: any) {
                          showToast(e?.message || 'Chyba', 'error');
                        }
                      }}
                      className="bg-stone-900 text-white py-4 rounded-2xl font-black uppercase tracking-widest text-[10px] hover:bg-green-600 transition disabled:opacity-50"
                    >
                      {scanBusy ? 'Nahrávám...' : 'Nahrát scan'}
                    </button>
                    <button
                      type="button"
                      disabled={!scanDoc || scanBusy}
                      onClick={async () => {
                        try {
                          await openScan();
                        } catch (e: any) {
                          showToast(e?.message || 'Chyba', 'error');
                        }
                      }}
                      className="bg-white text-stone-700 py-4 rounded-2xl font-black uppercase tracking-widest text-[10px] border border-stone-200 hover:bg-stone-50 transition disabled:opacity-50 flex items-center justify-center gap-2"
                    >
                      <ExternalLink size={16} /> Otevřít
                    </button>
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-stone-400 px-1">Telefon</label>
                    <input {...register('phone')} type="text" className="w-full border-none p-4 rounded-2xl outline-none ring-1 ring-stone-100 focus:ring-2 focus:ring-green-500 bg-stone-50/50 font-bold text-stone-700 transition" />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-stone-400 px-1">Datum narození</label>
                    <input {...register('date_of_birth')} type="date" className="w-full border-none p-4 rounded-2xl outline-none ring-1 ring-stone-100 focus:ring-2 focus:ring-green-500 bg-stone-50/50 font-bold text-stone-700 transition" />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <label className="text-[10px] font-black uppercase tracking-widest text-stone-400 px-1">Adresa</label>
                    <input {...register('address')} type="text" className="hidden" />
                    <AddressAutocomplete
                      lang={lang}
                      value={addressValue}
                      onChange={(v) => setValue('address', v, { shouldDirty: true })}
                      inputClassName="w-full border-none p-4 rounded-2xl outline-none ring-1 ring-stone-100 focus:ring-2 focus:ring-green-500 bg-stone-50/50 font-bold text-stone-700 transition"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-stone-400 px-1">Přihláška doručena</label>
                    <input {...register('application_received_at')} type="datetime-local" className="w-full border-none p-4 rounded-2xl outline-none ring-1 ring-stone-100 focus:ring-2 focus:ring-green-500 bg-stone-50/50 font-bold text-stone-700 transition" />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-stone-400 px-1">Interní poznámka</label>
                    <input {...register('notes_internal')} type="text" className="w-full border-none p-4 rounded-2xl outline-none ring-1 ring-stone-100 focus:ring-2 focus:ring-green-500 bg-stone-50/50 font-bold text-stone-700 transition" />
                  </div>
                </div>
              </div>
            )}
            
            <div className="pt-6 border-t border-stone-100 space-y-6">
              <div className="flex items-center gap-3 text-stone-900">
                <ShieldCheck size={20} className="text-green-600" /> 
                <h3 className="text-sm font-black uppercase tracking-widest">{dict.admin.permissions}</h3>
              </div>

              <div className="rounded-[2rem] border border-stone-100 bg-white p-6 space-y-4">
                <div className="flex flex-col gap-1">
                  <div className="text-[10px] font-black uppercase tracking-widest text-stone-400">Identity a role</div>
                  <p className="text-xs font-medium text-stone-500">
                    Jeden účet může mít více identit současně. Základní přístup nastavíte zde, pojmenované RBAC role se přiřazují v záložce Role.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {roleAssignments.length > 0 ? (
                    roleAssignments.map((assignment, index) => {
                      const meta = getRoleAssignmentMeta(assignment);
                      return (
                        <div
                          key={`${meta.roleName || 'role'}-${index}`}
                          className="rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3"
                        >
                          <div className="text-[10px] font-black uppercase tracking-widest text-stone-700">
                            {meta.roleName || 'Neznámá role'}
                          </div>
                          {(meta.assignedAtLabel || meta.assignedByEmail) ? (
                            <div className="mt-1 text-[10px] font-medium text-stone-400">
                              {meta.assignedAtLabel}
                              {meta.assignedAtLabel && meta.assignedByEmail ? ' • ' : ''}
                              {meta.assignedByEmail}
                            </div>
                          ) : null}
                        </div>
                      );
                    })
                  ) : (
                    <div className="text-xs font-medium text-stone-400">
                      {editingAdmin ? 'Žádné další RBAC role zatím nejsou přiřazené.' : 'RBAC role půjde přiřadit po vytvoření účtu v záložce Role.'}
                    </div>
                  )}
                </div>
              </div>

              <div className="bg-white rounded-[2rem] border border-stone-100 p-6">
                <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 mb-4">Nástroje</div>
                <label className="flex items-center justify-between gap-4">
                  <div className="flex flex-col">
                    <div className="text-sm font-black text-stone-900">Schránka důvěry</div>
                    <div className="text-xs text-stone-500 font-medium">Přístup do TrustBox sekce v adminu</div>
                  </div>
                  <input type="checkbox" {...register('trustbox_admin')} className="w-5 h-5 accent-green-600 rounded-lg" />
                </label>
                <label className="mt-4 flex items-center justify-between gap-4">
                  <div className="flex flex-col">
                    <div className="text-sm font-black text-stone-900">{dict.anonTrustBoxAdmin?.handlerLabel || 'Pověřená osoba anonymní schránky'}</div>
                    <div className="text-xs text-stone-500 font-medium">{dict.anonTrustBoxAdmin?.handlerHint || 'trust_box_handler – max. 2 osoby; jen ty vidí dešifrované podněty.'}</div>
                  </div>
                  <input type="checkbox" {...register('trust_box_handler')} className="w-5 h-5 accent-green-600 rounded-lg" />
                </label>
              </div>
              
              <div className="bg-stone-50/50 rounded-[2rem] border border-stone-100 overflow-hidden">
                <div className="max-h-[300px] overflow-y-auto custom-scrollbar">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-stone-100/50 text-[9px] font-black uppercase tracking-widest text-stone-400 sticky top-0 z-10">
                      <tr>
                        <th className="px-6 py-3">{dict.admin.module || 'Modul'}</th>
                        <th className="px-2 py-3 text-center">Zobrazit</th>
                        <th className="px-2 py-3 text-center">Upravit</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {modules.map((mod): ReactNode => (
                        <tr key={mod.id} className="hover:bg-white transition-colors group">
                          <td className="px-6 py-3 font-bold text-stone-600 group-hover:text-stone-900">{mod.label}</td>
                          <td className="px-2 py-3 text-center">
                            <input 
                              type="checkbox" 
                              {...register(`can_view_${mod.id}` as any)} 
                              onChange={(e) => {
                                const val = e.target.checked;
                                setValue(`can_view_${mod.id}` as any, val, { shouldDirty: true });
                                if (!val) setValue(`can_edit_${mod.id}` as any, false, { shouldDirty: true });
                              }}
                              className="w-4 h-4 accent-green-600 rounded-lg cursor-pointer"
                            />
                          </td>
                          <td className="px-2 py-3 text-center">
                            <input 
                              type="checkbox" 
                              {...register(`can_edit_${mod.id}` as any)} 
                              onChange={(e) => {
                                const val = e.target.checked;
                                setValue(`can_edit_${mod.id}` as any, val, { shouldDirty: true });
                                if (val) setValue(`can_view_${mod.id}` as any, true, { shouldDirty: true });
                              }}
                              className="w-4 h-4 accent-green-600 rounded-lg cursor-pointer"
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="rounded-[2rem] border-2 border-white/15 bg-black p-6 text-white space-y-4 shadow-xl">
                <h3 className="text-[10px] font-black uppercase tracking-[0.2em] text-stone-300">{dict.admin.globalRoles || 'Globální Role'}</h3>
                <div className="space-y-3">
                  <label className="flex items-center gap-3 cursor-pointer group">
                    <input type="checkbox" {...register('is_admin')} className="w-5 h-5 rounded-lg border-white/30 bg-black text-green-500 focus:ring-green-500" />
                    <div className="flex flex-col">
                      <span className="text-sm font-bold text-white group-hover:text-green-400 transition">{dict.admin.roleAdmin || 'Administrátor'}</span>
                      <span className="text-[10px] text-stone-300 font-medium">{dict.admin.roleAdminDesc}</span>
                    </div>
                  </label>
                  <label className="flex items-center gap-3 cursor-pointer group">
                    <input type="checkbox" {...register('is_member')} className="w-5 h-5 rounded-lg border-white/30 bg-black text-green-600 focus:ring-green-500" />
                    <div className="flex flex-col">
                      <span className="text-sm font-bold text-white group-hover:text-green-400 transition">{dict.admin.roleMember || 'Člen spolku'}</span>
                      <span className="text-[10px] text-stone-300 font-medium">{dict.admin.roleMemberDesc}</span>
                    </div>
                  </label>
                  {watch('is_member') ? (
                    <div className="grid grid-cols-2 gap-3 pt-2 border-t border-white/10">
                      <div className="space-y-1">
                        <div className="px-1 text-[10px] font-black uppercase tracking-widest text-stone-300">Členem od</div>
                        <input
                          {...register('member_since')}
                          type="date"
                          className="w-full rounded-2xl border-2 border-white/15 bg-white/10 px-4 py-3 text-xs font-bold text-white outline-none transition [color-scheme:dark] focus:border-green-500 focus:ring-2 focus:ring-green-500"
                        />
                      </div>
                      <div className="space-y-1">
                        <div className="px-1 text-[10px] font-black uppercase tracking-widest text-stone-300">Platnost do</div>
                        <input
                          {...register('member_expires_at')}
                          type="date"
                          className="w-full rounded-2xl border-2 border-white/15 bg-white/10 px-4 py-3 text-xs font-bold text-white outline-none transition [color-scheme:dark] focus:border-green-500 focus:ring-2 focus:ring-green-500"
                        />
                      </div>
                    </div>
                  ) : null}
                  <label className="flex items-center gap-3 cursor-pointer group pt-2 border-t border-white/10">
                    <input type="checkbox" {...register('can_manage_admins')} className="w-5 h-5 rounded-lg border-white/30 bg-black text-green-600 focus:ring-green-500" />
                    <span className="text-sm font-bold text-white group-hover:text-green-400 transition">{dict.admin.superAdmin || 'SuperAdmin'}</span>
                  </label>
                </div>
              </div>
            </div>

            <div className="flex gap-3 pt-4">
              {editingAdmin && (
                <button type="button" onClick={handleCancel} className="flex-1 py-4 bg-stone-100 text-stone-600 rounded-2xl font-black uppercase tracking-widest text-[10px] hover:bg-stone-200 transition-all">
                  {dict.admin.btnCancel}
                </button>
              )}
              <button type="submit" disabled={saveMutation.isPending} className="flex-[2] bg-green-600 text-white py-4 rounded-2xl font-black uppercase tracking-widest text-[10px] hover:bg-green-700 shadow-lg shadow-green-900/20 transition-all disabled:opacity-50">
                {saveMutation.isPending ? (dict.admin.btnSaving || 'Ukládám...') : (dict.admin.btnSaveUser || 'Uložit uživatele')}
              </button>
            </div>
          </form>
        </Drawer>

        {/* LIST SECTION */}
        <div className="bg-white p-8 rounded-[2.5rem] border border-stone-100 shadow-sm overflow-hidden">
          <div className="mb-10 p-6 rounded-[2rem] bg-stone-50 border border-stone-100">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div>
                <div className="text-[10px] font-black uppercase tracking-widest text-stone-400">Hromadné přidání</div>
                <div className="text-lg font-black text-stone-900">Vlož e-maily a systém pošle náhodná hesla</div>
                <div className="text-xs text-stone-500 font-medium mt-1">
                  Formát: <span className="font-black">email</span> nebo <span className="font-black">email;Jméno;Příjmení;role</span> (role: admin/member).
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setBulkDefaultRole('member')}
                  className={`px-4 py-2 rounded-2xl text-[10px] font-black uppercase tracking-widest border transition ${bulkDefaultRole === 'member' ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-stone-600 border-stone-200 hover:bg-stone-50'}`}
                >
                  Default: člen
                </button>
                <button
                  type="button"
                  onClick={() => setBulkDefaultRole('admin')}
                  className={`px-4 py-2 rounded-2xl text-[10px] font-black uppercase tracking-widest border transition ${bulkDefaultRole === 'admin' ? 'bg-green-600 text-white border-green-600' : 'bg-white text-stone-600 border-stone-200 hover:bg-stone-50'}`}
                >
                  Default: admin
                </button>
              </div>
            </div>

            <div className="mt-5 grid md:grid-cols-12 gap-4 items-start">
              <div className="md:col-span-9">
                <textarea
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  placeholder={"email@domena.cz\nemail2@domena.cz;Jméno;Příjmení;member\nemail3@domena.cz;;;admin"}
                  className="w-full min-h-[140px] bg-white rounded-[1.5rem] border border-stone-200 p-4 font-bold text-stone-700 focus:ring-2 focus:ring-green-500 outline-none"
                />
              </div>
              <div className="md:col-span-3 space-y-3">
                <div className="bg-white rounded-[1.5rem] border border-stone-200 p-4">
                  <div className="text-[10px] font-black uppercase tracking-widest text-stone-400">Nalezeno</div>
                  <div className="text-3xl font-black text-stone-900 mt-1">{parseBulkUsers(bulkText).length}</div>
                  <div className="text-[10px] text-stone-500 font-medium mt-1">platných řádků</div>
                </div>
                <button
                  type="button"
                  disabled={bulkMutation.isPending || parseBulkUsers(bulkText).length === 0}
                  onClick={() => bulkMutation.mutate({ users: parseBulkUsers(bulkText) })}
                  className="w-full bg-stone-900 text-white py-4 rounded-[1.5rem] font-black uppercase tracking-widest text-[10px] hover:bg-green-600 transition disabled:opacity-50"
                >
                  {bulkMutation.isPending ? (dict.admin?.btnLoading || 'Načítám...') : 'Hromadně přidat'}
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
            <h2 className="text-xl font-black text-stone-900">Seznam uživatelů</h2>
            <button
              type="button"
              onClick={() => {
                setEditingAdmin(null);
                setLoginAliases([]);
                setAliasInput('');
                setRoleAssignments([]);
                reset();
                setFormOpen(true);
              }}
              className="inline-flex items-center gap-2 rounded-2xl border-2 border-black bg-white px-4 py-3 font-bold text-black transition hover:border-green-600 hover:bg-green-50 hover:text-green-600 dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500 dark:hover:bg-green-950 dark:hover:text-green-500"
            >
              <UserPlus size={16} /> {dict.admin.addUser || 'Přidat uživatele'}
            </button>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={`${sortConfig.col}|${sortConfig.asc}`}
                onChange={(e) => {
                  const [col, asc] = e.target.value.split('|');
                  setSortConfig({ col, asc: asc === 'true' });
                }}
                className="px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs font-bold text-stone-700 outline-none focus:ring-2 focus:ring-green-500 transition cursor-pointer"
              >
                <option value="last_name|true">Příjmení (A-Z)</option>
                <option value="last_name|false">Příjmení (Z-A)</option>
                <option value="first_name|true">Jméno (A-Z)</option>
                <option value="first_name|false">Jméno (Z-A)</option>
                <option value="email|true">E-mail (A-Z)</option>
                <option value="email|false">E-mail (Z-A)</option>
                <option value="created_at|false">Nejnovější</option>
                <option value="created_at|true">Nejstarší</option>
              </select>

              <div className="bg-stone-100 p-1 rounded-xl flex">
                {['all', 'admin', 'member', 'other'].map(r => (
                  <button
                    key={r}
                    onClick={() => setRoleFilter(r as any)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${roleFilter === r ? 'bg-white shadow-sm text-stone-900' : 'text-stone-500 hover:text-stone-700'}`}
                  >
                    {r === 'all' ? 'Všichni' : r === 'admin' ? 'Admini' : r === 'member' ? 'Členové' : 'Ostatní'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="relative mb-6">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-stone-400" size={16} />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Hledat podle e-mailu, jména..."
              className="w-full pl-12 pr-4 py-3 bg-stone-50 border-none rounded-xl focus:ring-2 focus:ring-green-500 transition text-sm font-medium"
            />
          </div>

          {selectedIds.length > 0 && (
            <div className="bg-red-50 p-4 rounded-2xl border border-red-100 flex items-center justify-between animate-in fade-in zoom-in duration-200 mb-6">
              <span className="text-red-700 font-bold text-sm">Vybráno uživatelů: {selectedIds.length}</span>
              <button
                onClick={handleBulkDelete}
                className="bg-red-600 text-white px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 hover:bg-red-700 transition shadow-sm"
              >
                <Trash2 size={14} /> Smazat vybrané
              </button>
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-4">
            {usersQuery.isLoading ? (
              <div className="sm:col-span-2 p-10 text-center text-stone-400 font-bold uppercase tracking-widest text-xs bg-stone-50 rounded-[2rem] border border-dashed border-stone-200">
                {dict.admin.btnLoading || 'Načítám...'}
              </div>
            ) : (
              allUsers.map((u: any) => {
                const isAdmin = u.is_admin;
                const isMember = u.is_member;
                const isSelected = selectedIds.includes(u.id);

                return (
                  <div key={u.id} className={`flex gap-4 items-center p-5 rounded-[2rem] border transition-all group ${isSelected ? 'border-green-500 bg-green-50/10' : 'bg-stone-50/50 border-transparent hover:border-stone-100 hover:bg-white'}`}>
                    <div className="flex items-center">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={(e) => {
                          if (e.target.checked) setSelectedIds([...selectedIds, u.id]);
                          else setSelectedIds(selectedIds.filter(id => id !== u.id));
                        }}
                        className="w-5 h-5 text-green-600 rounded-lg border-stone-300 focus:ring-green-500 cursor-pointer"
                      />
                    </div>
                    <div className={`w-14 h-14 rounded-2xl flex items-center justify-center font-black text-lg uppercase shrink-0 transition-colors ${isAdmin ? 'bg-stone-900 text-white shadow-lg shadow-stone-900/20' : isMember ? 'bg-blue-100 text-blue-700' : 'bg-stone-200 text-stone-500'}`}>
                      {((u.first_name?.[0] || '') as string)}{((u.last_name?.[0] || '') as string)}
                    </div>
                    <div className="flex-grow min-w-0">
                      <h3 className="font-black text-stone-900 truncate">{u.first_name || 'Neznámý'} {u.last_name || 'Uživatel'}</h3>
                      <p className="text-xs text-stone-400 font-bold truncate mb-3">{u.email}</p>
                      <div className="flex flex-wrap gap-1.5">
                        {isAdmin && <span className="text-[8px] bg-green-100 text-green-700 px-2 py-0.5 rounded-full font-black uppercase tracking-widest">Admin</span>}
                        {isMember && <span className="text-[8px] bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full font-black uppercase tracking-widest">Člen</span>}
                        {u.can_manage_admins && <span className="text-[8px] bg-purple-100 text-purple-700 px-2 py-0.5 rounded-full font-black uppercase tracking-widest">SuperAdmin</span>}
                      </div>
                    </div>
                    <div className="flex flex-col gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button onClick={() => handleEdit(u)} className="p-2 text-stone-400 hover:text-green-600 hover:bg-green-50 rounded-xl transition-all"><Edit3 size={18} /></button>
                      {!u.can_manage_admins && (
                        <button onClick={() => deleteItem(u.id)} className="p-2 text-stone-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition-all"><Trash2 size={18} /></button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {allUsers.length === 0 && !usersQuery.isLoading && (
            <div className="p-10 text-center text-stone-400 font-bold text-sm bg-stone-50 rounded-[2rem] border border-dashed border-stone-200 mt-4">
              Žádní uživatelé neodpovídají filtru.
            </div>
          )}

          {usersQuery.hasNextPage && (
            <div className="flex justify-center pt-6">
              <button
                type="button"
                onClick={() => usersQuery.fetchNextPage()}
                disabled={usersQuery.isFetchingNextPage}
                className="px-6 py-3 rounded-2xl font-black uppercase tracking-widest text-[10px] border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 transition disabled:opacity-50"
              >
                {usersQuery.isFetchingNextPage ? (dict.admin.btnLoading || 'Načítám...') : (dict.admin.btnMore || 'Načíst další')}
              </button>
            </div>
          )}

        </div>
      </div>

      <CriticalConfirmDialog
        open={!!permConfirm}
        onClose={() => setPermConfirm(null)}
        onConfirm={() => {
          if (!permConfirm) return;
          saveMutation.mutate({ ...permConfirm.data, __confirmCritical: permConfirm.critical.length > 0 });
          setPermConfirm(null);
        }}
        title={
          lang === 'en'
            ? `Change permissions of ${String(editingAdmin?.email || '')}?`
            : `Změnit oprávnění uživatele ${String(editingAdmin?.email || '')}?`
        }
        message={lang === 'en' ? 'Review the permission changes before saving:' : 'Před uložením zkontrolujte změny oprávnění:'}
        diff={permConfirm ? { added: permConfirm.added, removed: permConfirm.removed } : null}
        criticalKeys={permConfirm?.critical}
        requireText={permConfirm?.critical.length ? 'SUPERADMIN' : null}
        prettyPerm={permKeyLabel}
        busy={saveMutation.isPending}
        lang={lang === 'en' ? 'en' : 'cs'}
      />

      <ConfirmModal 
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onConfirm={modalConfig.onConfirm}
        title={modalConfig.title}
        message={modalConfig.message}
      />
    </div>
  );
}
