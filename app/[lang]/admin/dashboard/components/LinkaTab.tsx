'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Phone,
  Plus,
  Save,
  Trash2,
  Edit3,
  Search,
  Upload,
  ExternalLink,
  FileJson,
  FileSpreadsheet,
  AlertTriangle,
  Check,
  X,
  RefreshCw,
} from 'lucide-react';
import AdminModuleHeader from './ui/AdminModuleHeader';
import AdminPanel from './ui/AdminPanel';
import InlinePulse from '@/app/components/InlinePulse';
import { useToast } from '@/app/context/ToastContext';
import {
  LinkaContact,
  nextContactId,
  contactMatches,
  normalizeImportedContacts,
} from '@/lib/apps-linka/types';
import { supabase } from '@/lib/supabase';

type FormState = Omit<LinkaContact, 'id'> & { id?: number | '' };
type BulkEditableField = 'oddeleni' | 'fakulta' | 'budova' | 'mistnost' | 'telefon';
type BulkValues = Record<BulkEditableField, string>;
type BulkApply = Record<BulkEditableField, boolean>;
type BulkEditState = {
  open: boolean;
  apply: BulkApply;
  values: BulkValues;
  errors: Partial<Record<BulkEditableField, string>>;
};

const FIELD_LABELS: Record<keyof LinkaContact, string> = {
  id: 'ID',
  jmeno: 'Jméno a tituly',
  oddeleni: 'Oddělení / katedra',
  fakulta: 'Fakulta / orgán',
  budova: 'Budova / lokace',
  mistnost: 'Místnost',
  klapka: 'Linka (4 číslice)',
  telefon: 'Telefon (nepovinné)',
  email: 'E-mail',
};

const FIELD_PLACEHOLDERS: Record<keyof LinkaContact, string> = {
  id: '',
  jmeno: 'Titul, jméno a příjmení',
  oddeleni: 'Katedra informatiky',
  fakulta: 'Fakulta agrobiologie, potravinových a přírodních zdrojů',
  budova: 'Kampus - Budova A',
  mistnost: 'A-301',
  klapka: '2001',
  telefon: '+420 224 38X XXX',
  email: 'jan.novák@fapp.czu.cz',
};

const EMPTY_FORM: FormState = {
  jmeno: '',
  oddeleni: '',
  fakulta: '',
  budova: '',
  mistnost: '',
  klapka: '',
  telefon: '',
  email: '',
};

const BULK_FIELDS: BulkEditableField[] = ['oddeleni', 'fakulta', 'budova', 'mistnost', 'telefon'];

const BULK_FIELD_LABELS: Record<BulkEditableField, string> = {
  oddeleni: 'Oddělení / katedra',
  fakulta: 'Fakulta / orgán',
  budova: 'Budova / lokace',
  mistnost: 'Místnost',
  telefon: 'Telefon',
};

const EMPTY_BULK_VALUES: BulkValues = {
  oddeleni: '',
  fakulta: '',
  budova: '',
  mistnost: '',
  telefon: '',
};

function createEmptyBulkEditState(): BulkEditState {
  return {
    open: false,
    apply: {
      oddeleni: false,
      fakulta: false,
      budova: false,
      mistnost: false,
      telefon: false,
    },
    values: { ...EMPTY_BULK_VALUES },
    errors: {},
  };
}

export default function LinkaTab() {
  const { showToast } = useToast();

  const [contacts, setContacts] = useState<LinkaContact[]>([]);
  const [version, setVersion] = useState<number>(0);
  const [lastUpdated, setLastUpdated] = useState<string>('');
  const [sourcePath, setSourcePath] = useState<string>('');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);

  const [search, setSearch] = useState('');
  const [editOpen, setEditOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [bulkEdit, setBulkEdit] = useState<BulkEditState>(createEmptyBulkEditState);

  const [editing, setEditing] = useState<{ dirty: boolean; idx: number | null; form: FormState; errors: Record<string, string> }>({
    dirty: false,
    idx: null,
    form: { ...EMPTY_FORM },
    errors: {},
  });

  const [globalErrors, setGlobalErrors] = useState<string[]>([]);
  const [warnedEmpty, setWarnedEmpty] = useState(false);

  const importFileRef = useRef<HTMLInputElement | null>(null);
  const selectAllRef = useRef<HTMLInputElement | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setGlobalErrors([]);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error('Nepřihlášen');
      const res = await fetch('/api/admin/apps/linka', { headers: { Authorization: `Bearer ${token}` } });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.ok) throw new Error(json?.error || 'Chyba načtení');
      const payload: any = json.data || {};
      setContacts(Array.isArray(payload.contacts) ? payload.contacts : []);
      setVersion(Number(payload.version) || 0);
      setLastUpdated(String(payload.lastUpdated || ''));
      setSourcePath(String(json.meta?.path || ''));
      setSelectedIds([]);
      setBulkEdit(createEmptyBulkEditState());
    } catch (e: any) {
      showToast(e?.message || 'Chyba', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filtered = useMemo(() => {
    const base = [...contacts];
    base.sort((a, b) => {
      const x = String(a.jmeno || '').localeCompare(String(b.jmeno || ''), 'cs-CZ');
      if (x !== 0) return x;
      return Number(a.id) - Number(b.id);
    });
    if (!search.trim()) return base;
    return base.filter((c) => contactMatches(c, search));
  }, [contacts, search]);

  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const filteredIds = useMemo(() => filtered.map((contact) => contact.id), [filtered]);
  const selectedCount = selectedIds.length;
  const allFilteredSelected = filteredIds.length > 0 && filteredIds.every((id) => selectedIdSet.has(id));
  const someFilteredSelected = filteredIds.some((id) => selectedIdSet.has(id));

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someFilteredSelected && !allFilteredSelected;
    }
  }, [allFilteredSelected, someFilteredSelected]);

  const validateField = (field: keyof LinkaContact, value: any, excludeId?: number): string => {
    const v = String(value || '').trim();
    switch (field) {
      case 'jmeno':
      case 'oddeleni':
      case 'fakulta':
      case 'budova':
        if (!v) return 'Povinné pole (max 200 znaků)';
        if (v.length > 200) return 'Max 200 znaků';
        return '';
      case 'mistnost':
        if (!v) return 'Povinné pole (max 100 znaků)';
        if (v.length > 100) return 'Max 100 znaků';
        return '';
      case 'klapka':
        if (!v) return 'Povinné pole (přesně 4 číslice)';
        if (!/^\d{4}$/.test(v)) return 'Musí být přesně 4 číslice';
        const dup = contacts.find((c) => c.klapka === v && c.id !== excludeId);
        if (dup) return `Linka ${v} už je obsazena (${dup.jmeno})`;
        return '';
      case 'telefon':
        // Nepovinné pole – prázdné je v pořádku.
        if (!v) return '';
        if (v.length > 40) return 'Max 40 znaků';
        if (!/^\+?[\d\s()/.-]{4,}$/.test(v)) return 'Neplatný telefon';
        return '';
      case 'email':
        if (!v) return 'Povinné pole';
        if (v.length > 200) return 'Max 200 znaků';
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return 'Neplatný e-mail';
        return '';
      default:
        return '';
    }
  };

  const startEdit = (contact: LinkaContact | null) => {
    setEditOpen(true);
    setEditing({
      dirty: false,
      idx: contact ? contacts.findIndex((c) => c.id === contact.id) : null,
      form: contact
        ? {
            id: contact.id,
            jmeno: contact.jmeno,
            oddeleni: contact.oddeleni,
            fakulta: contact.fakulta,
            budova: contact.budova,
            mistnost: contact.mistnost,
            klapka: contact.klapka,
            telefon: contact.telefon || '',
            email: contact.email,
          }
        : { ...EMPTY_FORM },
      errors: {},
    });
  };

  const cancelEdit = () => {
    setEditOpen(false);
    setEditing({ dirty: false, idx: null, form: { ...EMPTY_FORM }, errors: {} });
  };

  const updateField = (field: keyof FormState, raw: string, validate = false) => {
    const next = { ...editing.form, [field]: raw };
    const errors = { ...editing.errors };
    if (validate) {
      const excludeId = editing.form.id ? Number(editing.form.id) : undefined;
      const err = validateField(field as any, raw, excludeId);
      if (err) errors[String(field)] = err;
      else delete errors[String(field)];
    } else {
      delete errors[String(field)];
    }
    setEditing({ ...editing, dirty: true, form: next, errors });
  };

  const validateForm = (): boolean => {
    const err: Record<string, string> = {};
    const excludeId = editing.form.id ? Number(editing.form.id) : undefined;
    for (const key of Object.keys(EMPTY_FORM) as (keyof FormState)[]) {
      const msg = validateField(key as any, editing.form[key], excludeId);
      if (msg) err[key] = msg;
    }
    setEditing({ ...editing, errors: err });
    return Object.keys(err).length === 0;
  };

  const commitEdit = () => {
    if (!validateForm()) {
      showToast('Opravte chyby ve formuláři', 'error');
      return;
    }
    const form = editing.form;
    const nextContacts = [...contacts];
    const cleaned: LinkaContact = {
      id: 0,
      jmeno: String(form.jmeno || '').trim(),
      oddeleni: String(form.oddeleni || '').trim(),
      fakulta: String(form.fakulta || '').trim(),
      budova: String(form.budova || '').trim(),
      mistnost: String(form.mistnost || '').trim(),
      klapka: String(form.klapka || '').trim(),
      telefon: String(form.telefon || '').trim(),
      email: String(form.email || '').trim().toLowerCase(),
    };

    if (editing.idx != null && editing.form.id) {
      const idx = nextContacts.findIndex((c) => c.id === Number(editing.form.id));
      if (idx >= 0) {
        nextContacts[idx] = { ...cleaned, id: Number(editing.form.id) };
        setContacts(nextContacts);
        setEditOpen(false);
        setEditing({ dirty: false, idx: null, form: { ...EMPTY_FORM }, errors: {} });
        showToast('Změna uložena v paměti, nezapomeň vše dohromady ULOŽIT', 'info');
        return;
      }
    }

    const newId = nextContactId(nextContacts);
    nextContacts.push({ ...cleaned, id: newId });
    setContacts(nextContacts);
    setEditOpen(false);
    setEditing({ dirty: false, idx: null, form: { ...EMPTY_FORM }, errors: {} });
    showToast('Kontakt přidán do paměti, nezapomeň vše dohromady ULOŽIT', 'info');
  };

  const deleteContact = (id: number) => {
    if (!confirm('Opravdu smazat tento kontakt?')) return;
    setContacts((prev) => prev.filter((c) => c.id !== id));
    setSelectedIds((prev) => prev.filter((selectedId) => selectedId !== id));
    showToast('Kontakt odstraněn z paměti, nezapomeň vše dohromady ULOŽIT', 'info');
  };

  const saveAll = async () => {
    setSaving(true);
    setGlobalErrors([]);
    setWarnedEmpty(false);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error('Nepřihlášen');
      const res = await fetch('/api/admin/apps/linka', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ mode: 'save', contacts }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.ok) {
        const errs = Array.isArray(json?.errors) ? json.errors : [];
        setGlobalErrors(errs.length ? errs : [json?.error || 'Chyba při ukládání']);
        if (json?.contacts && Array.isArray(json.contacts) && json.contacts.length > 0) {
          setContacts(json.contacts);
        }
        showToast(errs[0] || json?.error || 'Chyba při ukládání', 'error');
        return;
      }
      setVersion(Number(json.version) || version + 1);
      setLastUpdated(String(json.lastUpdated || ''));
      if (Array.isArray(json?.data?.contacts)) {
        setContacts(json.data.contacts);
      }
      if (json.warnedEmpty) setWarnedEmpty(true);
      setSelectedIds([]);
      setBulkEdit(createEmptyBulkEditState());
      showToast('Data uložena', 'success');
    } catch (e: any) {
      showToast(e?.message || 'Chyba', 'error');
    } finally {
      setSaving(false);
    }
  };

  const downloadFile = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 500);
  };

  const runExport = async (format: 'json' | 'csv') => {
    setExporting(true);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error('Nepřihlášen');
      const res = await fetch('/api/admin/apps/linka', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ mode: 'export', format }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.ok) throw new Error(json?.error || 'Chyba exportu');
      downloadFile(String(json.filename), String(json.content || ''), String(json.mime || 'text/plain'));
      showToast(`Export ${format.toUpperCase()} hotový`, 'success');
    } catch (e: any) {
      showToast(e?.message || 'Chyba', 'error');
    } finally {
      setExporting(false);
    }
  };

  const triggerImport = () => {
    importFileRef.current?.click();
  };

  const onImportFile = async (file: File) => {
    const name = String(file.name || '').toLowerCase();
    const format: 'csv' | 'json' = name.endsWith('.csv') ? 'csv' : 'json';
    setImporting(true);
    try {
      const text = await file.text();
      let imported: LinkaContact[] = [];

      if (format === 'json') {
        const parsed = JSON.parse(text);
        const rawItems = Array.isArray(parsed) ? parsed : parsed && Array.isArray(parsed.contacts) ? parsed.contacts : null;
        if (!rawItems) throw new Error('Neplatný JSON import (očekávám pole nebo objekt s contacts[])');
        imported = normalizeImportedContacts(rawItems);
      } else {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (!token) throw new Error('Nepřihlášen');
        const res = await fetch('/api/admin/apps/linka', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ mode: 'import', format, content: text }),
        });
        const rawResponseText = await res.text();
        let json: Record<string, unknown> = {};
        try {
          json = rawResponseText ? JSON.parse(rawResponseText) : {};
        } catch {
          json = {};
        }
        if (!res.ok || !json?.ok) {
          throw new Error(String(json?.error || rawResponseText || 'Chyba importu'));
        }
        imported = Array.isArray(json?.preview) ? json.preview : [];
      }

      if (!imported.length) {
        showToast('Import neobsahuje žádné platné záznamy', 'error');
        return;
      }
      const merged = [...contacts];
      let added = 0;
      let updated = 0;
      for (const c of imported) {
        const id = Number(c.id);
        const base: LinkaContact = {
          id: 0,
          jmeno: String(c.jmeno || '').trim(),
          oddeleni: String(c.oddeleni || '').trim(),
          fakulta: String(c.fakulta || '').trim(),
          budova: String(c.budova || '').trim(),
          mistnost: String(c.mistnost || '').trim(),
          klapka: String(c.klapka || '').trim(),
          telefon: String(c.telefon || '').trim(),
          email: String(c.email || '').trim().toLowerCase(),
        };

        const idxById = Number.isFinite(id) && id > 0 ? merged.findIndex((m) => m.id === id) : -1;
        const idxByExtension = idxById < 0 ? merged.findIndex((m) => m.klapka === base.klapka) : -1;
        const idxByEmail = idxById < 0 && idxByExtension < 0 ? merged.findIndex((m) => m.email === base.email) : -1;
        const matchedIdx = idxById >= 0 ? idxById : idxByExtension >= 0 ? idxByExtension : idxByEmail;

        if (matchedIdx >= 0) {
          merged[matchedIdx] = { ...base, id: merged[matchedIdx].id };
          updated++;
          continue;
        }

        if (Number.isFinite(id) && id > 0 && !merged.some((m) => m.id === id)) {
          merged.push({ ...base, id });
          added++;
          continue;
        }
        const newId = nextContactId(merged);
        merged.push({ ...base, id: newId });
        added++;
      }
      setContacts(merged);
      showToast(`Import: přidáno ${added}, upraveno ${updated} kontaktů v paměti. Prosím proveďte ULOŽIT.`, 'success');
    } catch (e: any) {
      showToast(e?.message || 'Chyba', 'error');
    } finally {
      setImporting(false);
      if (importFileRef.current) importFileRef.current.value = '';
    }
  };

  const openPreview = () => {
    window.open('/apps/kontakty.json', '_blank', 'noopener,noreferrer');
  };

  const toggleContactSelection = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const toggleFilteredSelection = () => {
    if (filteredIds.length === 0) return;
    setSelectedIds((prev) => {
      if (allFilteredSelected) {
        return prev.filter((id) => !filteredIds.includes(id));
      }
      const next = new Set(prev);
      for (const id of filteredIds) next.add(id);
      return Array.from(next);
    });
  };

  const clearSelection = () => {
    setSelectedIds([]);
    setBulkEdit(createEmptyBulkEditState());
  };

  const openBulkEdit = () => {
    if (selectedCount === 0) {
      showToast('Nejdřív vyberte kontakty v tabulce', 'error');
      return;
    }
    setBulkEdit((prev) => ({ ...prev, open: true }));
  };

  const closeBulkEdit = () => {
    setBulkEdit(createEmptyBulkEditState());
  };

  const setBulkFieldEnabled = (field: BulkEditableField, enabled: boolean) => {
    setBulkEdit((prev) => ({
      ...prev,
      apply: { ...prev.apply, [field]: enabled },
      errors: { ...prev.errors, [field]: '' },
    }));
  };

  const setBulkFieldValue = (field: BulkEditableField, value: string) => {
    setBulkEdit((prev) => ({
      ...prev,
      values: { ...prev.values, [field]: value },
      errors: { ...prev.errors, [field]: '' },
    }));
  };

  const applyBulkEdit = () => {
    if (selectedCount === 0) {
      showToast('Nejdřív vyberte kontakty v tabulce', 'error');
      return;
    }

    const enabledFields = BULK_FIELDS.filter((field) => bulkEdit.apply[field]);
    if (enabledFields.length === 0) {
      showToast('Vyberte alespoň jedno pole pro hromadnou změnu', 'error');
      return;
    }

    const errors: Partial<Record<BulkEditableField, string>> = {};
    for (const field of enabledFields) {
      const nextValue = String(bulkEdit.values[field] || '').trim();
      const error = validateField(field, nextValue);
      if (error) errors[field] = error;
    }

    if (Object.keys(errors).length > 0) {
      setBulkEdit((prev) => ({ ...prev, errors }));
      showToast('Opravte chyby v hromadné úpravě', 'error');
      return;
    }

    setContacts((prev) =>
      prev.map((contact) => {
        if (!selectedIdSet.has(contact.id)) return contact;
        const nextContact = { ...contact };
        for (const field of enabledFields) {
          nextContact[field] = String(bulkEdit.values[field] || '').trim();
        }
        return nextContact;
      }),
    );

    showToast(`Hromadně upraveno ${selectedCount} kontaktů v paměti. Prosím proveďte ULOŽIT.`, 'success');
    closeBulkEdit();
  };

  const deleteSelectedContacts = () => {
    if (selectedCount === 0) {
      showToast('Nejdřív vyberte kontakty v tabulce', 'error');
      return;
    }
    const confirmed = confirm(`Opravdu smazat ${selectedCount} vybraných kontaktů?`);
    if (!confirmed) return;
    setContacts((prev) => prev.filter((contact) => !selectedIdSet.has(contact.id)));
    showToast(`Odstraněno ${selectedCount} kontaktů z paměti. Prosím proveďte ULOŽIT.`, 'info');
    clearSelection();
  };

  const hasAny = contacts.length > 0;
  const countFiltered = filtered.length;

  return (
    <div className="space-y-8 pb-16">
      <AdminModuleHeader
        title="Aplikace Linka"
        description="Správa kontaktů pro mobilní aplikaci. Veřejný JSON zůstává dostupný i při odstávce webu."
        actions={
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={loadData}
              disabled={loading}
              className="bg-white dark:bg-black text-black dark:text-white px-5 py-3 rounded-2xl font-bold flex items-center gap-2 hover:bg-green-50 dark:hover:bg-green-950 hover:text-green-600 dark:hover:text-green-500 hover:border-green-600 dark:hover:border-green-500 transition border-2 border-black dark:border-white disabled:opacity-50"
            >
              {loading ? <InlinePulse className="bg-green-500 dark:bg-green-400" size={16} /> : <RefreshCw size={18} />} Znovu načíst
            </button>
            <button
              type="button"
              onClick={openPreview}
              className="bg-white dark:bg-black text-black dark:text-white px-5 py-3 rounded-2xl font-bold flex items-center gap-2 hover:bg-green-50 dark:hover:bg-green-950 hover:text-green-600 dark:hover:text-green-500 hover:border-green-600 dark:hover:border-green-500 transition border-2 border-black dark:border-white"
            >
              <ExternalLink size={18} /> Náhled JSON
            </button>
            <button
              type="button"
              onClick={triggerImport}
              disabled={importing}
              className="bg-amber-50 dark:bg-amber-950 text-amber-800 dark:text-amber-400 px-5 py-3 rounded-2xl font-bold flex items-center gap-2 hover:bg-amber-100 dark:hover:bg-amber-900 transition border-2 border-amber-700 dark:border-amber-500 disabled:opacity-50"
            >
              {importing ? <InlinePulse className="bg-amber-500" size={16} /> : <Upload size={18} />} Import CSV/JSON
            </button>
            <input
              ref={importFileRef}
              type="file"
              accept=".csv,.json,application/json,text/csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onImportFile(f);
              }}
            />
            <div className="flex rounded-2xl overflow-hidden border-2 border-black dark:border-white">
              <button
                type="button"
                onClick={() => runExport('json')}
                disabled={exporting}
                className="bg-white dark:bg-black text-black dark:text-white px-5 py-3 font-bold flex items-center gap-2 hover:bg-green-50 dark:hover:bg-green-950 hover:text-green-600 dark:hover:text-green-500 transition disabled:opacity-50"
              >
                {exporting ? <InlinePulse className="bg-green-500 dark:bg-green-400" size={16} /> : <FileJson size={18} />} JSON
              </button>
              <div className="w-px bg-black dark:bg-white" />
              <button
                type="button"
                onClick={() => runExport('csv')}
                disabled={exporting}
                className="bg-white dark:bg-black text-black dark:text-white px-5 py-3 font-bold flex items-center gap-2 hover:bg-green-50 dark:hover:bg-green-950 hover:text-green-600 dark:hover:text-green-500 transition disabled:opacity-50"
              >
                {exporting ? <InlinePulse className="bg-green-500 dark:bg-green-400" size={16} /> : <FileSpreadsheet size={18} />} CSV
              </button>
            </div>
            <button
              type="button"
              onClick={saveAll}
              disabled={saving || loading}
              className="bg-green-600 dark:bg-green-500 text-white dark:text-black px-6 py-3 rounded-2xl font-black flex items-center gap-2 hover:bg-green-700 dark:hover:bg-green-400 transition border-2 border-green-700 dark:border-green-500 disabled:opacity-50"
            >
              {saving ? <InlinePulse className="bg-white dark:bg-black" size={16} /> : <Save size={18} />} Uložit změny
            </button>
          </div>
        }
      />

      <AdminPanel className="p-6 md:p-8 rounded-[2.5rem] space-y-6">
        <div className="grid gap-4 md:grid-cols-3">
          <div className="rounded-[2rem] border-2 border-green-600 bg-green-50/30 p-5 dark:border-green-500 dark:bg-green-950/30">
            <div className="text-[10px] font-black uppercase tracking-widest text-green-600 dark:text-green-500">Poslední synchronizace</div>
            <div className="mt-2 text-sm font-black text-black dark:text-white">
              {lastUpdated ? new Date(lastUpdated).toLocaleString('cs-CZ') : 'Bez záznamu'}
            </div>
            <div className="mt-2 text-xs font-bold text-stone-600 dark:text-stone-400">
              Stav exportu: {version > 0 ? 'uloženo' : 'čeká na první uložení'}
            </div>
          </div>
          <div className="p-5 rounded-[2rem] bg-blue-50/30 dark:bg-blue-950/30 border-2 border-blue-600 dark:border-blue-500">
            <div className="text-[10px] font-black uppercase tracking-widest text-blue-600 dark:text-blue-500">Počet kontaktů</div>
            <div className="text-black dark:text-white font-black text-2xl mt-1">{contacts.length}</div>
            <div className="text-stone-600 dark:text-stone-400 font-bold text-xs mt-1">
              Filtrováno: {countFiltered}
            </div>
          </div>
          <div className="p-5 rounded-[2rem] bg-stone-50/50 dark:bg-stone-950/50 border-2 border-black dark:border-white">
            <div className="text-[10px] font-black uppercase tracking-widest text-stone-500 dark:text-stone-400">Cesta k souboru</div>
            <div className="text-black dark:text-white font-bold text-sm mt-1 break-all">
              {sourcePath || '— není dostupné'}
            </div>
          </div>
        </div>

        {warnedEmpty && (
          <div className="p-5 rounded-[2rem] bg-amber-50/30 dark:bg-amber-950/30 border-2 border-amber-600 dark:border-amber-500 flex items-start gap-3">
            <AlertTriangle className="text-amber-600 dark:text-amber-500 shrink-0 mt-0.5" size={20} />
            <div>
              <div className="font-black text-amber-800 dark:text-amber-400">Upozornění: pole kontaktů je prázdné</div>
              <div className="font-bold text-amber-700 dark:text-amber-300 text-sm mt-1">
        Aplikace zůstane dostupná, ale uživatelé neuvidí žádné linky.
              </div>
            </div>
          </div>
        )}

        {globalErrors.length > 0 && (
          <div className="p-5 rounded-[2rem] bg-red-50/30 dark:bg-red-950/30 border-2 border-red-600 dark:border-red-500 space-y-1">
            <div className="font-black text-red-800 dark:text-red-400 flex items-center gap-2">
              <AlertTriangle size={18} /> Chyby (nelze uložit)
            </div>
            {globalErrors.map((e, i) => (
              <div key={i} className="font-bold text-red-700 dark:text-red-400 text-sm pl-7">• {e}</div>
            ))}
          </div>
        )}

        <div className="flex flex-col lg:flex-row gap-3">
          <label className="relative flex-1">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500" size={18} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Vyhledat v jménu, lince, katedře, místnosti, e-mailu… (bez diakritiky)"
              className="w-full pl-12 pr-4 py-4 rounded-2xl border-2 border-black dark:border-white bg-white dark:bg-black font-bold text-black dark:text-white placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:ring-2 focus:ring-green-500 outline-none"
            />
          </label>
          <button
            type="button"
            onClick={() => startEdit(null)}
            className="bg-green-50 dark:bg-green-950 text-green-700 dark:text-green-400 px-6 py-4 rounded-2xl font-black flex items-center justify-center gap-2 hover:bg-green-100 dark:hover:bg-green-900 transition border-2 border-green-600 dark:border-green-500"
          >
            <Plus size={18} /> Přidat kontakt
          </button>
        </div>

        <div className="space-y-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 dark:text-stone-500">
              Seznam kontaktů · {countFiltered} z {contacts.length}
            </div>
            <div className="flex flex-wrap items-center gap-3 rounded-[1.75rem] border-2 border-black bg-white px-4 py-3 dark:border-white dark:bg-black">
              <div className="text-sm font-black text-black dark:text-white">
                Vybráno: {selectedCount}
              </div>
              <button
                type="button"
                onClick={toggleFilteredSelection}
                disabled={countFiltered === 0}
                className="rounded-2xl border-2 border-black bg-white px-4 py-2 text-sm font-black text-black transition hover:border-green-600 hover:bg-green-50 hover:text-green-600 disabled:opacity-50 dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500 dark:hover:bg-green-950 dark:hover:text-green-500"
              >
                {allFilteredSelected ? 'Odebrat filtrované' : 'Vybrat filtrované'}
              </button>
              <button
                type="button"
                onClick={openBulkEdit}
                disabled={selectedCount === 0}
                className="rounded-2xl border-2 border-blue-600 bg-blue-50 px-4 py-2 text-sm font-black text-blue-700 transition hover:bg-blue-100 disabled:opacity-50 dark:border-blue-500 dark:bg-blue-950 dark:text-blue-400 dark:hover:bg-blue-900"
              >
                Hromadně upravit
              </button>
              <button
                type="button"
                onClick={deleteSelectedContacts}
                disabled={selectedCount === 0}
                className="rounded-2xl border-2 border-red-600 bg-red-50 px-4 py-2 text-sm font-black text-red-700 transition hover:bg-red-100 disabled:opacity-50 dark:border-red-500 dark:bg-red-950 dark:text-red-400 dark:hover:bg-red-900"
              >
                Hromadně smazat
              </button>
              <button
                type="button"
                onClick={clearSelection}
                disabled={selectedCount === 0}
                className="rounded-2xl border-2 border-black bg-white px-4 py-2 text-sm font-black text-black transition hover:border-green-600 hover:bg-green-50 hover:text-green-600 disabled:opacity-50 dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500 dark:hover:bg-green-950 dark:hover:text-green-500"
              >
                Zrušit výběr
              </button>
            </div>
          </div>
          {editOpen && (
            <AdminPanel className="rounded-[2.5rem] border-2 border-black bg-white p-6 sm:p-8 dark:border-white dark:bg-black">
              <div className="space-y-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-center gap-3 text-black dark:text-white">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl border-2 border-green-600 bg-green-50 text-green-700 dark:border-green-500 dark:bg-green-950 dark:text-green-400">
                      <Phone size={22} />
                    </div>
                    <div>
                      <div className="text-xl font-black">
                        {editing.idx != null || editing.form.id ? 'Upravit kontakt' : 'Přidat kontakt'}
                      </div>
                      <div className="text-sm font-bold text-stone-500 dark:text-stone-400">
                        Změna se připraví do seznamu a uloží se společně hlavním tlačítkem nahoře.
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={cancelEdit}
                    className="inline-flex items-center gap-2 rounded-2xl border-2 border-black bg-white px-4 py-3 font-bold text-black transition hover:border-green-600 hover:bg-green-50 hover:text-green-600 dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500 dark:hover:bg-green-950 dark:hover:text-green-500"
                  >
                    <X size={16} /> Zavřít
                  </button>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  {(['jmeno', 'oddeleni', 'fakulta', 'budova', 'mistnost', 'klapka', 'telefon', 'email'] as const).map((key) => {
                    const value: string = String((editing.form as any)[key] || '');
                    const err = editing.errors[key];
                    return (
                      <div key={key} className={key === 'email' ? 'md:col-span-2' : ''}>
                        <label className="mb-2 flex items-center justify-between px-1">
                          <span className="text-[10px] font-black uppercase tracking-widest text-stone-400 dark:text-stone-500">
                            {FIELD_LABELS[key]}
                            {key !== 'telefon' && <span className="ml-1 text-red-500">*</span>}
                          </span>
                          {err ? <span className="text-xs font-bold text-red-600 dark:text-red-400">{err}</span> : null}
                        </label>
                        <input
                          type={key === 'email' ? 'email' : key === 'telefon' ? 'tel' : 'text'}
                          inputMode={key === 'klapka' ? 'numeric' : key === 'telefon' ? 'tel' : undefined}
                          maxLength={key === 'mistnost' ? 100 : key === 'telefon' ? 40 : 200}
                          value={value}
                          onChange={(e) => updateField(key, e.target.value, false)}
                          onBlur={(e) => updateField(key, e.target.value, true)}
                          placeholder={FIELD_PLACEHOLDERS[key]}
                          className={`w-full rounded-2xl border-2 px-5 py-4 font-bold outline-none transition ${
                            err
                              ? 'border-red-600 bg-red-50/30 text-black focus:ring-2 focus:ring-red-500 dark:border-red-500 dark:bg-red-950/30 dark:text-white dark:focus:ring-red-400'
                              : 'border-black bg-white text-black placeholder:text-stone-400 focus:ring-2 focus:ring-green-500 dark:border-white dark:bg-black dark:text-white dark:placeholder:text-stone-500'
                          }`}
                        />
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-wrap justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={cancelEdit}
                    className="rounded-2xl border-2 border-black bg-white px-6 py-3 font-black text-black transition hover:border-green-600 hover:bg-green-50 hover:text-green-600 dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500 dark:hover:bg-green-950 dark:hover:text-green-500"
                  >
                    Zrušit
                  </button>
                  <button
                    type="button"
                    onClick={commitEdit}
                    className="flex items-center gap-2 rounded-2xl border-2 border-green-700 bg-green-600 px-8 py-3 font-black text-white transition hover:bg-green-700 dark:border-green-500 dark:bg-green-500 dark:text-black dark:hover:bg-green-400"
                  >
                    <Check size={18} />
                    {editing.idx != null || editing.form.id ? 'Uložit změny' : 'Přidat do seznamu'}
                  </button>
                </div>
              </div>
            </AdminPanel>
          )}
          {bulkEdit.open && (
            <AdminPanel className="rounded-[2.5rem] border-2 border-black bg-white p-6 sm:p-8 dark:border-white dark:bg-black">
              <div className="space-y-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="text-xl font-black text-black dark:text-white">Hromadná úprava kontaktů</div>
                    <div className="text-sm font-bold text-stone-500 dark:text-stone-400">
                      Změny se použijí na {selectedCount} vybraných kontaktů a uloží se společně hlavním tlačítkem nahoře.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={closeBulkEdit}
                    className="inline-flex items-center gap-2 rounded-2xl border-2 border-black bg-white px-4 py-3 font-bold text-black transition hover:border-green-600 hover:bg-green-50 hover:text-green-600 dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500 dark:hover:bg-green-950 dark:hover:text-green-500"
                  >
                    <X size={16} /> Zavřít
                  </button>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  {BULK_FIELDS.map((field) => {
                    const error = bulkEdit.errors[field];
                    return (
                      <div key={field} className={field === 'telefon' ? 'md:col-span-2' : ''}>
                        <label className="mb-2 flex items-center justify-between gap-3 px-1">
                          <span className="flex items-center gap-3">
                            <input
                              type="checkbox"
                              checked={bulkEdit.apply[field]}
                              onChange={(e) => setBulkFieldEnabled(field, e.target.checked)}
                              className="h-5 w-5 rounded border-2 border-black bg-white text-green-600 focus:ring-2 focus:ring-green-500 dark:border-white dark:bg-black dark:text-green-500"
                              aria-label={`Použít pole ${BULK_FIELD_LABELS[field]} pro hromadnou úpravu`}
                            />
                            <span className="text-[10px] font-black uppercase tracking-widest text-stone-400 dark:text-stone-500">
                              {BULK_FIELD_LABELS[field]}
                              {field !== 'telefon' && <span className="ml-1 text-red-500">*</span>}
                            </span>
                          </span>
                          {error ? <span className="text-xs font-bold text-red-600 dark:text-red-400">{error}</span> : null}
                        </label>
                        <input
                          type={field === 'telefon' ? 'tel' : 'text'}
                          inputMode={field === 'telefon' ? 'tel' : undefined}
                          maxLength={field === 'mistnost' ? 100 : field === 'telefon' ? 40 : 200}
                          value={bulkEdit.values[field]}
                          onChange={(e) => setBulkFieldValue(field, e.target.value)}
                          placeholder={FIELD_PLACEHOLDERS[field]}
                          disabled={!bulkEdit.apply[field]}
                          className={`w-full rounded-2xl border-2 px-5 py-4 font-bold outline-none transition ${
                            error
                              ? 'border-red-600 bg-red-50/30 text-black focus:ring-2 focus:ring-red-500 dark:border-red-500 dark:bg-red-950/30 dark:text-white dark:focus:ring-red-400'
                              : 'border-black bg-white text-black placeholder:text-stone-400 focus:ring-2 focus:ring-green-500 dark:border-white dark:bg-black dark:text-white dark:placeholder:text-stone-500'
                          } disabled:cursor-not-allowed disabled:opacity-50`}
                        />
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-wrap justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={closeBulkEdit}
                    className="rounded-2xl border-2 border-black bg-white px-6 py-3 font-black text-black transition hover:border-green-600 hover:bg-green-50 hover:text-green-600 dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500 dark:hover:bg-green-950 dark:hover:text-green-500"
                  >
                    Zrušit
                  </button>
                  <button
                    type="button"
                    onClick={applyBulkEdit}
                    className="flex items-center gap-2 rounded-2xl border-2 border-green-700 bg-green-600 px-8 py-3 font-black text-white transition hover:bg-green-700 dark:border-green-500 dark:bg-green-500 dark:text-black dark:hover:bg-green-400"
                  >
                    <Check size={18} />
                    Použít na vybrané
                  </button>
                </div>
              </div>
            </AdminPanel>
          )}
          {loading ? (
            <div className="p-10 rounded-[2rem] bg-green-50/30 dark:bg-green-950/30 border-2 border-black dark:border-white flex items-center gap-3 text-stone-600 dark:text-stone-400 font-bold">
              <InlinePulse className="bg-green-500 dark:bg-green-400" size={20} /> Načítám data…
            </div>
          ) : countFiltered === 0 ? (
            <div className="p-10 rounded-[2rem] bg-green-50/30 dark:bg-green-950/30 border-2 border-dashed border-black dark:border-white text-stone-600 dark:text-stone-400 font-bold text-center">
              {hasAny ? 'Žádné výsledky vyhledávání.' : 'Seznam kontaktů je prázdný. Přidejte první záznam tlačítkem výše.'}
            </div>
          ) : (
            <div className="overflow-x-auto -mx-2 md:mx-0">
              <table className="min-w-full border-separate border-spacing-0">
                <thead>
                  <tr className="text-left text-[10px] font-black uppercase tracking-widest text-stone-400 dark:text-stone-500">
                    <th className="py-3 px-3 md:px-4 w-12">
                      <input
                        ref={selectAllRef}
                        type="checkbox"
                        checked={allFilteredSelected}
                        onChange={toggleFilteredSelection}
                        className="h-5 w-5 rounded border-2 border-black bg-white text-green-600 focus:ring-2 focus:ring-green-500 dark:border-white dark:bg-black dark:text-green-500"
                        aria-label="Vybrat všechny filtrované kontakty"
                      />
                    </th>
                    <th className="py-3 px-3 md:px-4">Jméno</th>
                    <th className="py-3 px-3 md:px-4">Oddělení</th>
                    <th className="py-3 px-3 md:px-4">Fakulta</th>
                    <th className="py-3 px-3 md:px-4">Budova</th>
                    <th className="py-3 px-3 md:px-4">Místnost</th>
                    <th className="py-3 px-3 md:px-4">Linka</th>
                    <th className="py-3 px-3 md:px-4">Telefon</th>
                    <th className="py-3 px-3 md:px-4">E-mail</th>
                    <th className="py-3 px-3 md:px-4 text-right">Akce</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((c) => (
                    <tr key={c.id} className={`${selectedIdSet.has(c.id) ? 'bg-green-50/70 dark:bg-green-950/20' : ''} hover:bg-green-50 dark:hover:bg-green-950/30 transition`}>
                      <td className="py-3 px-3 md:px-4 border-t border-black/10 dark:border-white/10 align-top">
                        <input
                          type="checkbox"
                          checked={selectedIdSet.has(c.id)}
                          onChange={() => toggleContactSelection(c.id)}
                          className="mt-1 h-5 w-5 rounded border-2 border-black bg-white text-green-600 focus:ring-2 focus:ring-green-500 dark:border-white dark:bg-black dark:text-green-500"
                          aria-label={`Vybrat kontakt ${c.jmeno}`}
                        />
                      </td>
                      <td className="py-3 px-3 md:px-4 border-t border-black/10 dark:border-white/10 align-top">
                        <div className="font-black text-black dark:text-white">{c.jmeno}</div>
                        <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 dark:text-stone-500">#{c.id}</div>
                      </td>
                      <td className="py-3 px-3 md:px-4 border-t border-black/10 dark:border-white/10 align-top font-bold text-stone-700 dark:text-stone-400">{c.oddeleni}</td>
                      <td className="py-3 px-3 md:px-4 border-t border-black/10 dark:border-white/10 align-top font-bold text-stone-700 dark:text-stone-400">{c.fakulta}</td>
                      <td className="py-3 px-3 md:px-4 border-t border-black/10 dark:border-white/10 align-top font-bold text-stone-700 dark:text-stone-400">{c.budova}</td>
                      <td className="py-3 px-3 md:px-4 border-t border-black/10 dark:border-white/10 align-top font-bold text-stone-700 dark:text-stone-400">{c.mistnost}</td>
                      <td className="py-3 px-3 md:px-4 border-t border-black/10 dark:border-white/10 align-top">
                        <span className="inline-flex items-center gap-1 rounded-xl bg-green-50 dark:bg-green-950 border-2 border-green-600 dark:border-green-500 px-3 py-1 font-black text-green-800 dark:text-green-400">
                          <Phone size={14} />{c.klapka}
                        </span>
                      </td>
                      <td className="py-3 px-3 md:px-4 border-t border-black/10 dark:border-white/10 align-top font-bold text-stone-700 dark:text-stone-400 break-all">
                        {c.telefon || <span className="text-stone-400 dark:text-stone-600">—</span>}
                      </td>
                      <td className="py-3 px-3 md:px-4 border-t border-black/10 dark:border-white/10 align-top font-bold text-stone-700 dark:text-stone-400 break-all max-w-xs">{c.email}</td>
                      <td className="py-3 px-3 md:px-4 border-t border-black/10 dark:border-white/10 align-top text-right">
                        <div className="inline-flex gap-2">
                          <button
                            type="button"
                            onClick={() => startEdit(c)}
                            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-white dark:bg-black border-2 border-black dark:border-white text-black dark:text-white hover:bg-green-50 dark:hover:bg-green-950 hover:text-green-600 dark:hover:text-green-500 hover:border-green-600 dark:hover:border-green-500 transition font-bold"
                            aria-label="Upravit kontakt"
                          >
                            <Edit3 size={16} />
                            <span className="hidden sm:inline">Upravit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteContact(c.id)}
                            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-red-50 dark:bg-red-950 border-2 border-red-600 dark:border-red-500 text-red-700 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-900 transition font-bold"
                            aria-label="Smazat kontakt"
                          >
                            <Trash2 size={16} />
                            <span className="hidden sm:inline">Smazat</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </AdminPanel>

      <footer className="pt-2">
        <div className="text-center text-xs font-bold text-stone-500">
          Správa kontaktů pro aplikaci Linka · © Studentský spolek Pupen, z.s.
        </div>
      </footer>
    </div>
  );
}
