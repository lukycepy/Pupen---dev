'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useParams } from 'next/navigation';
import { ShieldCheck, Save, Trash2, UserPlus, History, LayoutTemplate } from 'lucide-react';
import { useToast } from '@/app/context/ToastContext';
import InlinePulse from '@/app/components/InlinePulse';
import AdminModuleHeader from './ui/AdminModuleHeader';
import AdminPanel from './ui/AdminPanel';
import Popover from '@/app/components/ui/Popover';
import {
  RBAC_MODULE_CATEGORIES,
  RBAC_MODULE_IDS,
  RBAC_MODULE_LABELS,
  RBAC_ROLE_TEMPLATES,
  diffPermissions,
  type RbacModuleId,
  type RbacRoleTemplate,
} from '@/lib/rbac/registry';
import CriticalConfirmDialog, { type PermissionDiff } from './ui/CriticalConfirmDialog';

type Role = { id: string; name: string; permissions: any; color_hex?: string; description?: string | null };
type Assignment = { user_id: string; role_id: string; assigned_at: string; assigned_by_email?: string | null; profiles?: any };
type Category = { id: string; labelCs: string; labelEn: string; modules: readonly string[] };
type AuditEntry = {
  id?: string | number;
  created_at?: string | null;
  admin_email?: string | null;
  admin_name?: string | null;
  action?: string | null;
  target_id?: string | null;
  details?: Record<string, any> | null;
};

type PendingConfirm = {
  title: string;
  message?: React.ReactNode;
  diff?: PermissionDiff | null;
  criticalKeys?: string[];
  requireText?: string | null;
  confirmLabel?: string;
  run: () => Promise<void>;
};

const SUPERADMIN_CONFIRM_TEXT = 'SUPERADMIN';

const BASE_KEYS = ['is_admin', 'is_member', 'can_manage_admins', 'trustbox_admin'] as const;
const MODULE_ID_SET = new Set<string>(RBAC_MODULE_IDS);

function moduleOfKey(k: string): string | null {
  const m = /^can_(view|edit)_(.+)$/.exec(String(k || ''));
  return m ? m[2] : null;
}

export default function RolesTab({ dict }: { dict: any }) {
  const params = useParams();
  const lang: 'cs' | 'en' = (params?.lang as string) === 'en' ? 'en' : 'cs';
  const t = useMemo(() => (dict?.adminRoles && typeof dict.adminRoles === 'object' ? dict.adminRoles : {}), [dict]);
  const errorMsg = useMemo(() => String((t as any)?.error || 'Chyba'), [t]);
  const { showToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [roles, setRoles] = useState<Role[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [permissionKeys, setPermissionKeys] = useState<string[]>([]);
  const [categories, setCategories] = useState<Category[]>(RBAC_MODULE_CATEGORIES as unknown as Category[]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [moduleFilter, setModuleFilter] = useState('');
  const [lastEffectiveByUser, setLastEffectiveByUser] = useState<Record<string, string[]>>({});
  const [trustboxPiiByUser, setTrustboxPiiByUser] = useState<Record<string, boolean>>({});
  const [trustboxSavingByUser, setTrustboxSavingByUser] = useState<Record<string, boolean>>({});

  const [editing, setEditing] = useState<Role | null>(null);
  const [roleName, setRoleName] = useState('');
  const [roleColorHex, setRoleColorHex] = useState('#16a34a');
  const [rolePerms, setRolePerms] = useState<any>({});
  const [roleDescription, setRoleDescription] = useState('');
  const [templates, setTemplates] = useState<RbacRoleTemplate[]>(RBAC_ROLE_TEMPLATES as unknown as RbacRoleTemplate[]);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const [assignQuery, setAssignQuery] = useState('');
  const [assignSelectedUser, setAssignSelectedUser] = useState<any>(null);
  const [assignResults, setAssignResults] = useState<any[]>([]);
  const [assignSearching, setAssignSearching] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [assignRoleId, setAssignRoleId] = useState('');
  const [assigning, setAssigning] = useState(false);
  const assignAnchorRef = useRef<HTMLDivElement>(null);

  const assignmentsGrouped = useMemo(() => {
    const out: Array<{ userId: string; profile: any; items: Assignment[] }> = [];
    const byUser = new Map<string, { userId: string; profile: any; items: Assignment[] }>();
    for (const a of assignments) {
      const userId = String(a.user_id || '').trim();
      if (!userId) continue;
      const prev = byUser.get(userId);
      if (prev) {
        prev.items.push(a);
      } else {
        byUser.set(userId, { userId, profile: a.profiles || null, items: [a] });
      }
    }
    for (const v of byUser.values()) out.push(v);
    out.sort((a, b) => {
      const at = a.items[0]?.assigned_at ? new Date(a.items[0].assigned_at).getTime() : 0;
      const bt = b.items[0]?.assigned_at ? new Date(b.items[0].assigned_at).getTime() : 0;
      return bt - at;
    });
    return out;
  }, [assignments]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error('Unauthorized');
      const res = await fetch('/api/admin/roles', { headers: { Authorization: `Bearer ${token}` } });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'Error');
      setRoles(Array.isArray(json?.roles) ? json.roles : []);
      setAssignments(Array.isArray(json?.assignments) ? json.assignments : []);
      setPermissionKeys(Array.isArray(json?.permissionKeys) ? json.permissionKeys : []);
      if (Array.isArray(json?.categories) && json.categories.length) setCategories(json.categories as Category[]);
      setAudit(Array.isArray(json?.audit) ? (json.audit as AuditEntry[]) : []);
      if (Array.isArray(json?.templates) && json.templates.length) setTemplates(json.templates as RbacRoleTemplate[]);

      try {
        const tbRes = await fetch('/api/admin/trustbox/admins', { headers: { Authorization: `Bearer ${token}` } });
        const tbJson = await tbRes.json().catch(() => ({}));
        if (tbRes.ok && Array.isArray(tbJson?.items)) {
          const next: Record<string, boolean> = {};
          for (const it of tbJson.items) {
            const userId = String(it?.user_id || '').trim();
            if (!userId) continue;
            next[userId] = it?.can_view_pii === true;
          }
          setTrustboxPiiByUser(next);
        }
      } catch {}
    } catch (e: any) {
      showToast(e?.message || errorMsg, 'error');
    } finally {
      setLoading(false);
    }
  }, [errorMsg, showToast]);

  useEffect(() => {
    load();
  }, [load]);

  const moduleLabel = useCallback(
    (moduleId: string) => {
      const l = MODULE_ID_SET.has(moduleId) ? RBAC_MODULE_LABELS[moduleId as RbacModuleId] : null;
      return l ? l[lang] : moduleId.replaceAll('_', ' ');
    },
    [lang],
  );

  // Základní klíče (bez modulů), které server skutečně povoluje.
  const baseKeys = useMemo(() => BASE_KEYS.filter((k) => permissionKeys.includes(k)), [permissionKeys]);

  // Moduly seskupené do kategorií; moduly mimo kategorie spadnou do „Ostatní“.
  const moduleGroups = useMemo(() => {
    const available = new Set<string>();
    for (const k of permissionKeys) {
      const m = moduleOfKey(k);
      if (m) available.add(m);
    }
    const used = new Set<string>();
    const out: Array<{ id: string; label: string; modules: string[] }> = [];
    for (const c of categories) {
      const mods = (c.modules || []).filter((m) => available.has(m));
      mods.forEach((m) => used.add(m));
      if (mods.length) out.push({ id: c.id, label: lang === 'en' ? c.labelEn : c.labelCs, modules: mods });
    }
    const rest = Array.from(available).filter((m) => !used.has(m));
    if (rest.length) out.push({ id: 'other', label: lang === 'en' ? 'Other' : 'Ostatní', modules: rest });
    return out;
  }, [categories, lang, permissionKeys]);

  const filteredModuleGroups = useMemo(() => {
    const q = moduleFilter.trim().toLowerCase();
    if (!q) return moduleGroups;
    return moduleGroups
      .map((g) => ({
        ...g,
        modules: g.label.toLowerCase().includes(q) ? g.modules : g.modules.filter((m) => m.includes(q) || moduleLabel(m).toLowerCase().includes(q)),
      }))
      .filter((g) => g.modules.length);
  }, [moduleFilter, moduleGroups, moduleLabel]);

  const allModuleIds = useMemo(() => moduleGroups.flatMap((g) => g.modules), [moduleGroups]);

  const setModulePerm = useCallback((moduleId: string, kind: 'view' | 'edit', on: boolean) => {
    setRolePerms((p: any) => {
      const next = { ...(p || {}) };
      if (kind === 'edit') {
        next[`can_edit_${moduleId}`] = on;
        if (on) next[`can_view_${moduleId}`] = true; // upravovat zahrnuje čtení
      } else {
        next[`can_view_${moduleId}`] = on;
        if (!on) next[`can_edit_${moduleId}`] = false;
      }
      return next;
    });
  }, []);

  const setModulesAll = useCallback((moduleIds: string[], on: boolean) => {
    setRolePerms((p: any) => {
      const next = { ...(p || {}) };
      for (const m of moduleIds) {
        next[`can_view_${m}`] = on;
        next[`can_edit_${m}`] = on;
      }
      return next;
    });
  }, []);

  const isModulesAllOn = useCallback(
    (moduleIds: string[]) => moduleIds.length > 0 && moduleIds.every((m) => !!rolePerms?.[`can_view_${m}`] && !!rolePerms?.[`can_edit_${m}`]),
    [rolePerms],
  );

  const holdersByRole = useMemo(() => {
    const out: Record<string, number> = {};
    for (const a of assignments) out[String(a.role_id)] = (out[String(a.role_id)] || 0) + 1;
    return out;
  }, [assignments]);

  const rolesById = useMemo(() => new Map(roles.map((r) => [String(r.id), r])), [roles]);

  const computeEffectiveKeys = useCallback(
    (roleIds: string[]) => {
      const enabled = new Set<string>();
      for (const rid of roleIds) {
        const r = rolesById.get(String(rid));
        const perms = r?.permissions && typeof r.permissions === 'object' ? r.permissions : {};
        for (const [k, v] of Object.entries(perms)) {
          if (!permissionKeys.includes(k)) continue;
          if (v) enabled.add(k);
        }
      }
      return Array.from(enabled);
    },
    [permissionKeys, rolesById],
  );

  const prettyPerm = useCallback(
    (k: string) => {
      const s = String(k || '').trim();
      if (s === 'can_manage_admins') return t?.permSuperadmin || 'SuperAdmin';
      if (s === 'is_admin') return t?.permAdmin || 'Admin';
      if (s === 'is_member') return t?.permMember || (dict?.member?.sidebarSubtitle || 'Člen');
      if (s === 'trustbox_admin') return dict?.admin?.tabTrustbox || 'TrustBox';
      if (s.startsWith('can_edit_')) return `${moduleLabel(s.replace('can_edit_', ''))}: ${t?.colEdit || 'Upravovat'}`;
      if (s.startsWith('can_view_')) return `${moduleLabel(s.replace('can_view_', ''))}: ${t?.colView || 'Číst'}`;
      return s.replaceAll('_', ' ');
    },
    [dict?.admin?.tabTrustbox, dict?.member?.sidebarSubtitle, moduleLabel, t],
  );

  const startCreate = () => {
    setEditing(null);
    setRoleName('');
    setRoleColorHex('#16a34a');
    setRolePerms({});
    setRoleDescription('');
  };

  const startEdit = (r: Role) => {
    setEditing(r);
    setRoleName(r.name || '');
    setRoleColorHex(String(r.color_hex || '#16a34a'));
    setRolePerms(r.permissions && typeof r.permissions === 'object' ? r.permissions : {});
    setRoleDescription(String(r.description || ''));
  };

  // Šablona = předvyplněný editor; pokud role stejného jména už existuje, otevře se k úpravě.
  const startFromTemplate = (tpl: RbacRoleTemplate) => {
    const existing = roles.find((r) => String(r.name || '').trim().toLowerCase() === tpl.name.trim().toLowerCase());
    if (existing) {
      startEdit(existing);
      showToast(lang === 'en' ? `Role "${tpl.name}" already exists – opened for editing.` : `Role „${tpl.name}“ už existuje – otevřena k úpravě.`, 'info');
      return;
    }
    setEditing(null);
    setRoleName(tpl.name);
    setRoleColorHex(tpl.colorHex);
    setRolePerms({ ...tpl.permissions });
    setRoleDescription(lang === 'en' ? tpl.descriptionEn : tpl.descriptionCs);
  };

  // Jen klíče, které server skutečně povoluje (stejně jako pickPermissions v API).
  const cleanPerms = useCallback(
    (m: any) => {
      const out: Record<string, boolean> = {};
      for (const [k, v] of Object.entries(m && typeof m === 'object' ? m : {})) {
        if (permissionKeys.length && !permissionKeys.includes(k)) continue;
        out[k] = v === true;
      }
      return out;
    },
    [permissionKeys],
  );

  const runConfirm = async () => {
    if (!pendingConfirm) return;
    setConfirmBusy(true);
    try {
      await pendingConfirm.run();
      setPendingConfirm(null);
    } finally {
      setConfirmBusy(false);
    }
  };

  const textColorForBg = (hex: string) => {
    const h = String(hex || '').trim();
    const m = h.match(/^#([0-9a-f]{6})$/i);
    if (!m) return '#ffffff';
    const v = m[1];
    const r = parseInt(v.slice(0, 2), 16);
    const g = parseInt(v.slice(2, 4), 16);
    const b = parseInt(v.slice(4, 6), 16);
    const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    return lum > 0.6 ? '#111827' : '#ffffff';
  };

  const saveRole = async (confirmCritical = false) => {
    setSaving(true);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error('Unauthorized');
      const res = await fetch('/api/admin/roles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          id: editing?.id || null,
          name: roleName,
          description: roleDescription,
          color_hex: roleColorHex,
          permissions: rolePerms,
          confirmCritical,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'Error');
      showToast(String(t.saved || 'Uloženo'), 'success');
      await load();
      setEditing(null);
      setRoleName('');
      setRoleColorHex('#16a34a');
      setRolePerms({});
      setRoleDescription('');
    } catch (e: any) {
      showToast(e?.message || (t?.error || 'Chyba'), 'error');
    } finally {
      setSaving(false);
    }
  };

  // Před uložením: přehled změn oprávnění (diff); změna SuperAdmina = 2. krok potvrzení.
  const requestSaveRole = () => {
    const before = cleanPerms(editing?.permissions || {});
    const after = cleanPerms(rolePerms);
    const d = diffPermissions(before, after);
    const holders = editing ? holdersByRole[String(editing.id)] || 0 : 0;
    const isEn = lang === 'en';
    if (!d.changed && editing) {
      void saveRole(false);
      return;
    }
    setPendingConfirm({
      title: editing
        ? isEn
          ? `Save changes to role "${roleName.trim()}"?`
          : `Uložit změny role „${roleName.trim()}“?`
        : isEn
          ? `Create role "${roleName.trim()}"?`
          : `Vytvořit roli „${roleName.trim()}“?`,
      message: editing
        ? isEn
          ? `The change applies immediately to ${holders} user(s) holding this role.`
          : `Změna se okamžitě projeví u ${holders} uživatel(ů) s touto rolí.`
        : undefined,
      diff: { added: d.added, removed: d.removed },
      criticalKeys: d.critical,
      requireText: d.critical.length ? SUPERADMIN_CONFIRM_TEXT : null,
      confirmLabel: t.save || (isEn ? 'Save' : 'Uložit'),
      run: () => saveRole(d.critical.length > 0),
    });
  };

  const inUseMessage = (count: number) =>
    String(t.deleteInUse || 'Roli nelze smazat: je přiřazena {count} uživatelům. Nejdřív ji uživatelům odeberte.').replace('{count}', String(count));

  const deleteRole = async (id: string) => {
    const holders = holdersByRole[String(id)] || 0;
    if (holders > 0) {
      showToast(inUseMessage(holders), 'error');
      return;
    }
    const role = rolesById.get(String(id));
    const name = String(role?.name || '').trim();
    const isSuper = role?.permissions?.can_manage_admins === true;
    setPendingConfirm({
      title: String(t.confirmDelete || 'Opravdu smazat roli?') + (name ? ` „${name}“` : ''),
      message:
        lang === 'en'
          ? `Deleting a role cannot be undone. The role grants ${Object.values(cleanPerms(role?.permissions)).filter(Boolean).length} permission(s)${isSuper ? ', including SuperAdmin' : ''}.`
          : `Smazání role nelze vrátit. Role uděluje ${Object.values(cleanPerms(role?.permissions)).filter(Boolean).length} oprávnění${isSuper ? ', včetně SuperAdmin' : ''}.`,
      requireText: name || id,
      confirmLabel: lang === 'en' ? 'Delete role' : 'Smazat roli',
      run: () => doDeleteRole(id, name || id),
    });
  };

  const doDeleteRole = async (id: string, confirmName: string) => {
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error('Unauthorized');
      const res = await fetch(`/api/admin/roles/${id}?confirm=${encodeURIComponent(confirmName)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 409) {
        // Mezitím mohl roli někdo přiřadit – obnovíme data a ukážeme srozumitelnou hlášku.
        await load();
        const m = /(\d+)/.exec(String(json?.error || ''));
        showToast(inUseMessage(m ? Number(m[1]) : 1), 'error');
        return;
      }
      if (!res.ok) throw new Error(json?.error || 'Error');
      showToast(String(t.deleted || 'Smazáno'), 'success');
      if (editing?.id === id) startCreate();
      await load();
    } catch (e: any) {
      showToast(e?.message || (t?.error || 'Chyba'), 'error');
    }
  };

  const updateAssignment = async ({
    userId,
    email,
    roleId,
    action,
    confirmCritical,
  }: {
    userId?: string | null;
    email?: string | null;
    roleId?: string | null;
    action?: string;
    confirmCritical?: boolean;
  }) => {
    setAssigning(true);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error('Unauthorized');
      const res = await fetch('/api/admin/roles/assign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          userId: userId || null,
          email: email || null,
          roleId: roleId || null,
          action: action || null,
          confirmCritical: confirmCritical === true,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'Error');
      showToast(String(t.saved || 'Uloženo'), 'success');

      if (userId && Array.isArray(json?.enabledKeys)) {
        setLastEffectiveByUser((prev) => ({ ...prev, [String(userId)]: json.enabledKeys.map((x: any) => String(x)) }));
      }
      if ((action || '').toLowerCase() !== 'unassign') {
        setAssignQuery('');
        setAssignSelectedUser(null);
        setAssignResults([]);
        setAssignOpen(false);
        setAssignRoleId('');
      }
      await load();
    } catch (e: any) {
      showToast(e?.message || (t?.error || 'Chyba'), 'error');
    } finally {
      setAssigning(false);
    }
  };

  // Před změnou přiřazení: diff efektivních oprávnění z rolí (před → po).
  const requestAssignmentChange = (opts: { userId: string; email?: string | null; roleId?: string | null; action: 'assign' | 'unassign' | 'clear'; userLabel: string }) => {
    const current = assignments.filter((a) => String(a.user_id) === String(opts.userId)).map((a) => String(a.role_id));
    let next: string[] = current;
    if (opts.action === 'assign' && opts.roleId) next = Array.from(new Set([...current, String(opts.roleId)]));
    if (opts.action === 'unassign' && opts.roleId) next = current.filter((r) => r !== String(opts.roleId));
    if (opts.action === 'clear') next = [];
    const toMap = (keys: string[]) => Object.fromEntries(keys.map((k) => [k, true]));
    const d = diffPermissions(toMap(computeEffectiveKeys(current)), toMap(computeEffectiveKeys(next)));
    const roleNameTxt = opts.roleId ? String(rolesById.get(String(opts.roleId))?.name || '') : '';
    const isEn = lang === 'en';
    const verb =
      opts.action === 'assign'
        ? isEn ? `Assign role "${roleNameTxt}"` : `Přiřadit roli „${roleNameTxt}“`
        : opts.action === 'unassign'
          ? isEn ? `Remove role "${roleNameTxt}"` : `Odebrat roli „${roleNameTxt}“`
          : isEn ? 'Remove all roles' : 'Odebrat všechny role';
    setPendingConfirm({
      title: `${verb} – ${opts.userLabel}?`,
      message: d.changed
        ? isEn
          ? 'Change of permissions granted by roles (manually granted permissions in the profile stay unchanged):'
          : 'Změna oprávnění udělených rolemi (ručně udělená oprávnění v profilu zůstávají):'
        : isEn
          ? 'Effective role permissions do not change (another role already grants them).'
          : 'Efektivní oprávnění z rolí se nemění (uděluje je už jiná role).',
      diff: { added: d.added, removed: d.removed },
      criticalKeys: d.critical,
      requireText: d.critical.length ? SUPERADMIN_CONFIRM_TEXT : null,
      run: () =>
        updateAssignment({
          userId: opts.userId,
          email: opts.email || null,
          roleId: opts.roleId || null,
          action: opts.action,
          confirmCritical: d.critical.length > 0,
        }),
    });
  };

  const setTrustboxPii = async (userId: string, canViewPii: boolean) => {
    const uid = String(userId || '').trim();
    if (!uid) return;
    setTrustboxSavingByUser((prev) => ({ ...prev, [uid]: true }));
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error('Unauthorized');
      const res = await fetch('/api/admin/trustbox/admins', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ userId: uid, canViewPii }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'Error');
      setTrustboxPiiByUser((prev) => ({ ...prev, [uid]: canViewPii }));
      showToast(String(t.saved || 'Uloženo'), 'success');
    } catch (e: any) {
      showToast(e?.message || (t?.error || 'Chyba'), 'error');
    } finally {
      setTrustboxSavingByUser((prev) => ({ ...prev, [uid]: false }));
    }
  };

  useEffect(() => {
    const q = String(assignQuery || '').trim();
    if (assignSelectedUser) return;
    if (q.length < 2) {
      setAssignResults([]);
      setAssignSearching(false);
      return;
    }
    let cancelled = false;
    setAssignSearching(true);
    const tmr = setTimeout(async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (!token) throw new Error('Unauthorized');
        const res = await fetch(`/api/admin/users/search?query=${encodeURIComponent(q)}&limit=10`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json?.error || 'Error');
        if (cancelled) return;
        setAssignResults(Array.isArray(json?.users) ? json.users : []);
      } catch {
        if (cancelled) return;
        setAssignResults([]);
      } finally {
        if (cancelled) return;
        setAssignSearching(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(tmr);
    };
  }, [assignQuery, assignSelectedUser]);

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <AdminModuleHeader
        title={t.title || dict.admin?.tabRoles || 'Role'}
        description={t.description || 'Pojmenované role s oprávněními a přiřazení uživatelům.'}
        actions={
          <div className="flex items-center gap-2 px-4 py-2 bg-stone-50 rounded-xl border border-stone-100">
            <ShieldCheck size={16} className="text-green-600" />
            <span className="text-[10px] font-black uppercase tracking-widest text-stone-500">{t.superAdminBadge || 'SuperAdmin'}</span>
          </div>
        }
      />

      {loading ? (
        <div className="bg-white rounded-[2.5rem] border shadow-sm p-10 flex items-center justify-center">
          <InlinePulse className="bg-stone-200" size={18} />
        </div>
      ) : (
        <div className="grid lg:grid-cols-2 gap-6">
          <AdminPanel className="p-8 space-y-6">
            <div className="flex items-center justify-between gap-4">
              <div className="text-lg font-black text-stone-900">{t.title || dict.admin?.tabRoles || 'Role'}</div>
              <button
                type="button"
                onClick={startCreate}
                className="px-4 py-3 rounded-2xl text-[10px] font-black uppercase tracking-widest border transition bg-white text-stone-700 border-stone-200 hover:bg-stone-50"
              >
                {t.addRole || dict.admin?.btnAdd || 'Přidat'}
              </button>
            </div>

            <div className="grid gap-3">
              {roles.map((r) => (
                <div key={r.id} className="flex items-center justify-between gap-3 bg-stone-50 border border-stone-100 rounded-[2rem] px-6 py-5">
                  <div className="min-w-0">
                    <div className="font-black text-stone-900 truncate flex items-center gap-2">
                      <span
                        className="inline-flex h-3 w-3 rounded-full border"
                        style={{ backgroundColor: String(r.color_hex || '#64748b'), borderColor: String(r.color_hex || '#64748b') }}
                      />
                      <span className="truncate">{r.name}</span>
                    </div>
                    {r.description ? <div className="text-xs font-medium text-stone-500 mt-1 line-clamp-2">{r.description}</div> : null}
                    <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 mt-1">
                      {(() => {
                        const count = Object.keys(r.permissions || {}).filter((k) => (r.permissions || {})[k]).length;
                        const tpl = String(t.permissionsCount || '{count} oprávnění');
                        return tpl.replace('{count}', String(count));
                      })()}
                      {' • '}
                      <UserPlus size={10} className="inline -mt-0.5" /> {holdersByRole[String(r.id)] || 0}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => startEdit(r)}
                      className="px-4 py-3 rounded-2xl text-[10px] font-black uppercase tracking-widest border transition bg-white text-stone-700 border-stone-200 hover:bg-stone-50"
                    >
                      {t.editRole || dict.admin?.btnEdit || 'Upravit'}
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteRole(r.id)}
                      className="px-4 py-3 rounded-2xl text-[10px] font-black uppercase tracking-widest border transition bg-red-50 text-red-700 border-red-200 hover:bg-red-100"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
              {roles.length === 0 && (
                <div className="py-10 text-center text-stone-400 font-bold uppercase tracking-widest text-xs">
                  {t.emptyRoles || dict.admin?.empty || 'Žádné role'}
                </div>
              )}
            </div>

            {templates.length ? (
              <div className="space-y-3 border-t border-stone-100 pt-6">
                <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-stone-400 px-1">
                  <LayoutTemplate size={12} /> {t.templatesTitle || 'Šablony rolí'}
                </div>
                <div className="grid gap-2">
                  {templates.map((tpl) => {
                    const exists = roles.some((r) => String(r.name || '').trim().toLowerCase() === tpl.name.trim().toLowerCase());
                    const count = Object.values(tpl.permissions || {}).filter(Boolean).length;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => startFromTemplate(tpl)}
                        className="text-left rounded-2xl border border-dashed border-stone-200 px-5 py-4 hover:border-green-400 hover:bg-green-50/40 transition"
                      >
                        <div className="flex items-center gap-2 font-black text-stone-900">
                          <span className="inline-flex h-3 w-3 rounded-full" style={{ backgroundColor: tpl.colorHex }} />
                          {tpl.name}
                          <span className="ml-auto text-[9px] font-black uppercase tracking-widest text-stone-400">
                            {exists ? t.templateExists || 'existuje – upravit' : String(t.permissionsCount || '{count} oprávnění').replace('{count}', String(count))}
                          </span>
                        </div>
                        <div className="mt-1 text-xs font-medium text-stone-500">{lang === 'en' ? tpl.descriptionEn : tpl.descriptionCs}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </AdminPanel>

          <AdminPanel className="p-8 space-y-6">
            <div className="text-lg font-black text-stone-900">{editing ? (t.editRole || dict.admin?.btnEdit || 'Upravit') : (t.addRole || dict.admin?.btnAdd || 'Přidat')}</div>
            <div className="space-y-2">
              <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 px-1">{t.nameLabel || dict.admin?.labelName || 'Název'}</div>
              <input
                value={roleName}
                onChange={(e) => setRoleName(e.target.value)}
                className="w-full bg-stone-50 border-none rounded-2xl px-5 py-4 font-bold text-stone-700 focus:ring-2 focus:ring-green-500 transition"
              />
            </div>

            <div className="space-y-2">
              <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 px-1">{t.descriptionLabel || 'Popis role'}</div>
              <textarea
                value={roleDescription}
                onChange={(e) => setRoleDescription(e.target.value)}
                rows={2}
                maxLength={500}
                className="w-full bg-stone-50 border-none rounded-2xl px-5 py-3 font-medium text-sm text-stone-700 focus:ring-2 focus:ring-green-500 transition"
              />
            </div>

            <div className="space-y-2">
              <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 px-1">{t.colorLabel || 'Barva role'}</div>
              <div className="flex items-center gap-3">
                <input
                  type="color"
                  value={roleColorHex}
                  onChange={(e) => setRoleColorHex(e.target.value)}
                  className="h-12 w-12 rounded-xl border border-stone-200 bg-white"
                  aria-label={t.colorLabel || 'Barva role'}
                />
                <input
                  value={roleColorHex}
                  onChange={(e) => setRoleColorHex(e.target.value)}
                  className="flex-1 bg-stone-50 border-none rounded-2xl px-5 py-4 font-bold text-stone-700 focus:ring-2 focus:ring-green-500 transition"
                  placeholder="#16a34a"
                />
                <span
                  className="px-3 py-2 rounded-full text-[9px] font-black uppercase tracking-widest border"
                  style={{ backgroundColor: roleColorHex, borderColor: roleColorHex, color: textColorForBg(roleColorHex) }}
                >
                  {roleName?.trim() ? roleName.trim() : 'Role'}
                </span>
              </div>
            </div>

            {baseKeys.length ? (
              <div className="space-y-2">
                <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 px-1">{t.baseTitle || t.groupBase || 'Základní přístup'}</div>
                <div className="grid sm:grid-cols-2 gap-3">
                  {baseKeys.map((k) => {
                    const on = !!rolePerms?.[k];
                    return (
                      <button
                        key={k}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setRolePerms((p: any) => ({ ...(p || {}), [k]: !on }))}
                        className={`px-5 py-4 rounded-2xl text-[10px] font-black uppercase tracking-widest transition-all border ${
                          on ? 'bg-green-600 text-white border-green-600 shadow-lg' : 'bg-white text-stone-500 border-stone-200 hover:bg-stone-50'
                        }`}
                      >
                        {prettyPerm(k)}
                      </button>
                    );
                  })}
                </div>
                {rolePerms?.can_manage_admins ? (
                  <div className="text-[11px] font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3">
                    {t.superadminNote || 'SuperAdmin má automaticky plný přístup ke všem sekcím.'}
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 px-1">{t.matrixTitle || 'Matice oprávnění'}</div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setModulesAll(allModuleIds, true)}
                    className="px-3 py-2 rounded-xl text-[9px] font-black uppercase tracking-widest border bg-white text-stone-700 border-stone-200 hover:bg-stone-50 transition"
                  >
                    {t.selectAll || 'Vybrat vše'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setModulesAll(allModuleIds, false)}
                    className="px-3 py-2 rounded-xl text-[9px] font-black uppercase tracking-widest border bg-white text-stone-700 border-stone-200 hover:bg-stone-50 transition"
                  >
                    {t.clearAll || 'Zrušit vše'}
                  </button>
                </div>
              </div>
              <input
                value={moduleFilter}
                onChange={(e) => setModuleFilter(e.target.value)}
                placeholder={t.filterPlaceholder || 'Filtrovat moduly…'}
                className="w-full bg-stone-50 border-none rounded-2xl px-5 py-3 font-bold text-sm text-stone-700 focus:ring-2 focus:ring-green-500 transition"
              />
              <div className="text-[10px] font-bold text-stone-400 px-1">{t.editImpliesView || 'Upravovat zahrnuje i čtení.'}</div>

              <div className="space-y-4 max-h-[32rem] overflow-auto pr-1">
                {filteredModuleGroups.map((g) => {
                  const allOn = isModulesAllOn(g.modules);
                  return (
                    <div key={g.id} className="border border-stone-100 rounded-2xl overflow-hidden">
                      <div className="flex items-center justify-between gap-2 bg-stone-50 px-4 py-3">
                        <div className="text-[10px] font-black uppercase tracking-widest text-stone-600">{g.label}</div>
                        <label className="flex items-center gap-2 text-[9px] font-black uppercase tracking-widest text-stone-500 cursor-pointer">
                          <input type="checkbox" checked={allOn} onChange={() => setModulesAll(g.modules, !allOn)} className="accent-green-600" />
                          {t.categoryAll || 'Celá kategorie'}
                        </label>
                      </div>
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="text-[9px] font-black uppercase tracking-widest text-stone-400">
                            <th className="text-left font-black px-4 py-2" />
                            <th className="w-20 font-black px-2 py-2">{t.colView || 'Číst'}</th>
                            <th className="w-20 font-black px-2 py-2">{t.colEdit || 'Upravovat'}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {g.modules.map((m) => {
                            const view = !!rolePerms?.[`can_view_${m}`];
                            const edit = !!rolePerms?.[`can_edit_${m}`];
                            return (
                              <tr key={m} className="border-t border-stone-100">
                                <td className="px-4 py-2 font-bold text-stone-700" title={m}>
                                  {moduleLabel(m)}
                                </td>
                                <td className="text-center px-2 py-2">
                                  <input
                                    type="checkbox"
                                    checked={view || edit}
                                    disabled={edit}
                                    onChange={(e) => setModulePerm(m, 'view', e.target.checked)}
                                    aria-label={`${moduleLabel(m)}: ${t.colView || 'Číst'}`}
                                    className="h-4 w-4 accent-green-600"
                                  />
                                </td>
                                <td className="text-center px-2 py-2">
                                  <input
                                    type="checkbox"
                                    checked={edit}
                                    onChange={(e) => setModulePerm(m, 'edit', e.target.checked)}
                                    aria-label={`${moduleLabel(m)}: ${t.colEdit || 'Upravovat'}`}
                                    className="h-4 w-4 accent-green-600"
                                  />
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  );
                })}
                {filteredModuleGroups.length === 0 ? (
                  <div className="py-6 text-center text-stone-400 font-bold text-xs">{t.noResults || 'Nic nenalezeno.'}</div>
                ) : null}
              </div>
            </div>

            <button
              type="button"
              onClick={requestSaveRole}
              disabled={saving || !roleName.trim()}
              className="w-full bg-green-600 text-white py-4 rounded-2xl font-black uppercase tracking-widest text-[10px] hover:bg-green-700 transition shadow-lg shadow-green-600/20 flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {saving ? <InlinePulse className="bg-white/80" size={14} /> : <Save size={16} />} {t.save || dict.admin?.btnSave || 'Uložit'}
            </button>
          </AdminPanel>

          <AdminPanel className="p-8 space-y-6 lg:col-span-2">
            <div className="flex items-center justify-between gap-4">
              <div className="text-lg font-black text-stone-900">{t.assignmentsTitle || dict.admin?.tabRoleAssign || 'Přiřazení'}</div>
            </div>

            <div className="grid md:grid-cols-3 gap-4">
              <div className="md:col-span-1">
                <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 px-1">{t.assignUserLabel || 'Uživatel'}</div>
                <div className="relative" ref={assignAnchorRef}>
                  <input
                    value={assignSelectedUser ? `${String(assignSelectedUser.first_name || '').trim()} ${String(assignSelectedUser.last_name || '').trim()}`.trim() : assignQuery}
                    onChange={(e) => {
                      setAssignSelectedUser(null);
                      setAssignQuery(e.target.value);
                      setAssignOpen(true);
                    }}
                    onFocus={() => setAssignOpen(true)}
                    onBlur={() => setTimeout(() => setAssignOpen(false), 120)}
                    placeholder={t.assignUserPlaceholder || 'Začněte psát jméno…'}
                    className="w-full bg-stone-50 border-none rounded-2xl px-5 py-4 font-bold text-stone-700 focus:ring-2 focus:ring-green-500 transition"
                  />
                  {assignOpen && !assignSelectedUser ? (
                    <Popover
                      open={assignOpen && !assignSelectedUser}
                      onClose={() => setAssignOpen(false)}
                      anchorRef={assignAnchorRef}
                      placement="bottom-start"
                      offset={8}
                      matchWidth
                      zIndex={200}
                      panelClassName="bg-white border border-stone-200 rounded-2xl shadow-xl overflow-hidden"
                    >
                      {assignSearching ? (
                        <div className="p-4 text-stone-400 font-bold text-sm">{t.loading}</div>
                      ) : assignResults.length ? (
                        <div className="max-h-72 overflow-auto">
                          {assignResults.map((u: any) => {
                            const first = String(u.first_name || '').trim();
                            const last = String(u.last_name || '').trim();
                            const full = `${first} ${last}`.trim() || String(u.email || '').trim();
                            const emailValue = String(u.email || '').trim();
                            return (
                              <button
                                key={String(u.id)}
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => {
                                  setAssignSelectedUser(u);
                                  setAssignQuery('');
                                  setAssignResults([]);
                                  setAssignOpen(false);
                                }}
                                className="w-full text-left px-5 py-4 hover:bg-stone-50 transition"
                              >
                                <div className="font-black text-stone-900">{full}</div>
                                <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 mt-1">
                                  {emailValue}
                                  {u.is_member ? ` • ${t.memberBadge}` : ''}
                                  {u.is_admin ? ` • ${t.adminBadge}` : ''}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="p-4 text-stone-400 font-bold text-sm">{t.noResults}</div>
                      )}
                    </Popover>
                  ) : null}
                </div>
                {assignSelectedUser?.email ? (
                  <div className="mt-2 text-[10px] font-black uppercase tracking-widest text-stone-400 px-1">{String(assignSelectedUser.email)}</div>
                ) : null}
              </div>
              <div className="md:col-span-1">
                <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 px-1">{t.assignRoleLabel}</div>
                <select
                  value={assignRoleId}
                  onChange={(e) => setAssignRoleId(e.target.value)}
                  className="w-full bg-stone-50 border-none rounded-2xl px-5 py-4 font-bold text-stone-700 focus:ring-2 focus:ring-green-500 transition"
                >
                  <option value="">—</option>
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-1 flex items-end gap-3">
                <button
                  type="button"
                  disabled={assigning || !assignSelectedUser?.id || !assignRoleId}
                  onClick={() =>
                    requestAssignmentChange({
                      userId: String(assignSelectedUser.id),
                      email: assignSelectedUser?.email ? String(assignSelectedUser.email) : null,
                      roleId: assignRoleId,
                      action: 'assign',
                      userLabel:
                        `${String(assignSelectedUser.first_name || '').trim()} ${String(assignSelectedUser.last_name || '').trim()}`.trim() ||
                        String(assignSelectedUser.email || ''),
                    })
                  }
                  className="w-full bg-stone-900 text-white py-4 rounded-2xl font-black uppercase tracking-widest text-[10px] hover:bg-green-600 transition disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {assigning ? <InlinePulse className="bg-white/80" size={14} /> : <UserPlus size={16} />} {t.assign}
                </button>
              </div>
            </div>

            <div className="mt-6 grid gap-3">
              {assignmentsGrouped.map((g) => (
                <div key={g.userId} className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-stone-50 border border-stone-100 rounded-[2rem] px-6 py-5">
                  <div className="min-w-0">
                    <div className="font-black text-stone-900 truncate">
                      {g.profile?.first_name || ''} {g.profile?.last_name || ''}{' '}
                      <span className="text-stone-400 font-bold">{g.profile?.email ? `(${g.profile.email})` : ''}</span>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {g.items.map((a) => {
                        const role = rolesById.get(String(a.role_id));
                        const colorHex = String(role?.color_hex || '#64748b');
                        const label = String(role?.name || a.role_id || '').trim();
                        return (
                          <span
                            key={`${g.userId}_${a.role_id}`}
                            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[9px] font-black uppercase tracking-widest border"
                            style={{ backgroundColor: colorHex, borderColor: colorHex, color: textColorForBg(colorHex) }}
                          >
                            {label}
                            {g.profile?.email ? (
                              <button
                                type="button"
                                disabled={assigning}
                                onClick={() =>
                                  requestAssignmentChange({
                                    userId: String(g.userId),
                                    email: String(g.profile.email),
                                    roleId: String(a.role_id),
                                    action: 'unassign',
                                    userLabel: `${g.profile?.first_name || ''} ${g.profile?.last_name || ''}`.trim() || String(g.profile.email),
                                  })
                                }
                                className="ml-1 inline-flex items-center justify-center h-5 w-5 rounded-full bg-white/20 hover:bg-white/30 transition disabled:opacity-50"
                                aria-label={t.unassign || 'Odebrat'}
                              >
                                <Trash2 size={12} />
                              </button>
                            ) : null}
                          </span>
                        );
                      })}
                      {g.items.some((a) => a.assigned_by_email) ? (
                        <span className="text-[10px] font-bold text-stone-400 truncate">
                          {String(g.items.find((a) => a.assigned_by_email)?.assigned_by_email || '')}
                        </span>
                      ) : null}
                    </div>

                    {(() => {
                      const roleIds = g.items.map((x) => String(x.role_id));
                      const computedKeys = lastEffectiveByUser[String(g.userId)] || computeEffectiveKeys(roleIds);
                      const isTrustbox = computedKeys.includes('trustbox_admin');
                      const canViewPii = trustboxPiiByUser[String(g.userId)] === true;
                      const busy = trustboxSavingByUser[String(g.userId)] === true;
                      return (
                        <div className="mt-4 flex flex-wrap items-center gap-2">
                          {computedKeys.length ? (
                            computedKeys
                              .slice()
                              .sort()
                              .slice(0, 10)
                              .map((k) => (
                                <span
                                  key={`${g.userId}-perm-${k}`}
                                  className="px-2.5 py-1 rounded-full bg-white border border-stone-200 text-[9px] font-black uppercase tracking-widest text-stone-600"
                                  title={String(k)}
                                >
                                  {prettyPerm(k)}
                                </span>
                              ))
                          ) : (
                            <span className="text-[11px] font-bold text-stone-400">{t.noEffective || (dict?.common?.none || '—')}</span>
                          )}
                          {computedKeys.length > 10 ? (
                            <span className="text-[11px] font-bold text-stone-400">+{computedKeys.length - 10}</span>
                          ) : null}
                          {isTrustbox ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setTrustboxPii(String(g.userId), !canViewPii)}
                              className={[
                                'ml-auto shrink-0 px-4 py-2 rounded-2xl text-[10px] font-black uppercase tracking-widest border transition disabled:opacity-50',
                                canViewPii ? 'bg-stone-900 text-white border-stone-900 hover:bg-stone-800' : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-50',
                              ].join(' ')}
                            >
                              {busy
                                ? t.saving || 'Ukládám…'
                                : canViewPii
                                  ? t.trustboxPiiOn || 'PII: zapnuto'
                                  : t.trustboxPiiOff || 'PII: vypnuto'}
                            </button>
                          ) : null}
                        </div>
                      );
                    })()}
                  </div>
                  {g.profile?.email ? (
                    <button
                      type="button"
                      disabled={assigning}
                      onClick={() =>
                        requestAssignmentChange({
                          userId: String(g.userId),
                          email: String(g.profile.email),
                          roleId: null,
                          action: 'clear',
                          userLabel: `${g.profile?.first_name || ''} ${g.profile?.last_name || ''}`.trim() || String(g.profile.email),
                        })
                      }
                      className="shrink-0 px-5 py-4 rounded-2xl text-[10px] font-black uppercase tracking-widest border transition bg-white text-stone-700 border-stone-200 hover:bg-stone-50 disabled:opacity-50"
                    >
                      {t.unassign || 'Odebrat'} vše
                    </button>
                  ) : null}
                </div>
              ))}
              {assignmentsGrouped.length === 0 && (
                <div className="py-10 text-center text-stone-400 font-bold uppercase tracking-widest text-xs">
                  {t.emptyAssignments || 'Žádná přiřazení'}
                </div>
              )}
            </div>
          </AdminPanel>

          <AdminPanel className="p-8 space-y-4 lg:col-span-2">
            <div className="flex items-center gap-2 text-lg font-black text-stone-900">
              <History size={18} className="text-stone-400" /> {t.auditTitle || 'Historie změn rolí'}
            </div>
            {audit.length ? (
              <div className="grid gap-2 max-h-[28rem] overflow-auto pr-1">
                {audit.map((a, i) => {
                  const d = a.details && typeof a.details === 'object' ? a.details : {};
                  const roleName = String(d.role_name || d.name || '').trim();
                  const role = d.role_id ? rolesById.get(String(d.role_id)) : a.target_id ? rolesById.get(String(a.target_id)) : undefined;
                  const colorHex = String(d.color_hex || role?.color_hex || '#64748b');
                  const added: string[] = Array.isArray(d.added) ? d.added.map(String) : [];
                  const removed: string[] = Array.isArray(d.removed) ? d.removed.map(String) : [];
                  const when = a.created_at ? new Date(a.created_at).toLocaleString(lang === 'en' ? 'en-GB' : 'cs-CZ') : '';
                  return (
                    <div key={String(a.id ?? i)} className="bg-stone-50 border border-stone-100 rounded-2xl px-5 py-3">
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="font-bold text-stone-400">{when}</span>
                        <span className="px-2 py-0.5 rounded-full bg-stone-900 text-white text-[9px] font-black uppercase tracking-widest">
                          {String(a.action || '').replace(/^ROLE_/, '')}
                        </span>
                        {roleName ? (
                          <span
                            className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-widest border"
                            style={{ backgroundColor: colorHex, borderColor: colorHex, color: textColorForBg(colorHex) }}
                          >
                            {roleName}
                          </span>
                        ) : null}
                        {d.email ? <span className="font-bold text-stone-600">→ {String(d.email)}</span> : null}
                        <span className="ml-auto font-bold text-stone-400 truncate">{String(a.admin_name || a.admin_email || '')}</span>
                      </div>
                      {added.length || removed.length ? (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {added.map((k) => (
                            <span
                              key={`a-${k}`}
                              title={`${t.auditAdded || 'přidáno'}: ${k}`}
                              className="px-2 py-0.5 rounded-full bg-green-50 border border-green-200 text-[9px] font-black text-green-700"
                            >
                              + {prettyPerm(k)}
                            </span>
                          ))}
                          {removed.map((k) => (
                            <span
                              key={`r-${k}`}
                              title={`${t.auditRemoved || 'odebráno'}: ${k}`}
                              className="px-2 py-0.5 rounded-full bg-red-50 border border-red-200 text-[9px] font-black text-red-700"
                            >
                              − {prettyPerm(k)}
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="py-6 text-center text-stone-400 font-bold uppercase tracking-widest text-xs">{t.auditEmpty || 'Zatím žádné změny.'}</div>
            )}
          </AdminPanel>
        </div>
      )}

      <CriticalConfirmDialog
        open={!!pendingConfirm}
        onClose={() => setPendingConfirm(null)}
        onConfirm={runConfirm}
        title={pendingConfirm?.title || ''}
        message={pendingConfirm?.message}
        diff={pendingConfirm?.diff || null}
        criticalKeys={pendingConfirm?.criticalKeys}
        requireText={pendingConfirm?.requireText || null}
        confirmLabel={pendingConfirm?.confirmLabel}
        prettyPerm={prettyPerm}
        busy={confirmBusy}
        lang={lang}
      />
    </div>
  );
}
