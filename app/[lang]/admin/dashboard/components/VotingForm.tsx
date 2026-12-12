'use client';

import React, { useEffect, useState } from 'react';
import { Loader2, Plus, X } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import { authJson } from '@/lib/http/auth-fetch';
import AdminPanel from './ui/AdminPanel';

export type AdminVote = {
  id: string;
  body: string;
  title: string;
  title_en: string | null;
  description: string | null;
  description_en: string | null;
  options: Array<{ key: string; label: string; label_en?: string | null }>;
  approval_option_key: string | null;
  starts_at: string;
  ends_at: string;
  quorum_type: string;
  quorum_value: number;
  approval_threshold: string;
  eligible_scope: string;
  eligible_user_ids: string[];
  allow_proxy: boolean;
  is_secret?: boolean;
  vote_type?: 'single' | 'multiple' | 'ranked';
  max_choices?: number | null;
  allow_vote_change?: boolean;
  discussion_enabled?: boolean;
  attachments?: Array<{ label: string; url: string }>;
  eligible_role_id?: string | null;
  proxy_deadline_hours: number | null;
  max_proxies_per_holder: number | null;
  status: 'draft' | 'published' | 'closed' | 'cancelled';
  eligible_count?: number;
  participation?: number;
};

type Member = { id: string; email: string | null; first_name: string | null; last_name: string | null };

const isDefaultOptions = (o: AdminVote['options']) => o.length === 3 && o.map((x) => x.key).join() === 'yes,no,abstain';
const toLocal = (iso: string | null | undefined) => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const memberName = (m: Member) => `${m.first_name || ''} ${m.last_name || ''}`.trim() || m.email || m.id.slice(0, 8);

export default function VotingForm({ initial, onSaved, onCancel }: { initial: AdminVote | null; onSaved: () => void; onCancel: () => void }) {
  const t = useDictionary().adminVoting;
  const err = (code: string) => (t.errors as Record<string, string>)[code] || code;
  const [f, setF] = useState(() => ({
    body: initial?.body || 'per_rollam',
    title: initial?.title || '',
    title_en: initial?.title_en || '',
    description: initial?.description || '',
    description_en: initial?.description_en || '',
    starts_at: toLocal(initial?.starts_at),
    ends_at: toLocal(initial?.ends_at),
    option_mode: initial && !isDefaultOptions(initial.options) ? 'custom' : 'default',
    options: initial && !isDefaultOptions(initial.options) ? initial.options : [{ key: '', label: '', label_en: '' }, { key: '', label: '', label_en: '' }],
    approval_threshold: initial?.approval_threshold || 'simple_majority',
    approval_option_key: initial?.approval_option_key || '',
    quorum_type: initial?.quorum_type || 'percent',
    quorum_value: String(initial?.quorum_value ?? 50),
    eligible_scope: initial?.eligible_scope || 'members',
    allow_proxy: initial?.allow_proxy ?? false,
    is_secret: initial?.is_secret ?? true,
    vote_type: initial?.vote_type || 'single',
    max_choices: initial?.max_choices == null ? '' : String(initial.max_choices),
    allow_vote_change: initial?.allow_vote_change ?? false,
    discussion_enabled: initial?.discussion_enabled ?? false,
    attachments: initial?.attachments?.length ? initial.attachments : [] as Array<{ label: string; url: string }>,
    eligible_role_id: initial?.eligible_role_id || '',
    proxy_deadline_hours: initial?.proxy_deadline_hours == null ? '' : String(initial.proxy_deadline_hours),
    max_proxies_per_holder: initial?.max_proxies_per_holder == null ? '' : String(initial.max_proxies_per_holder),
  }));
  const [selected, setSelected] = useState<Member[]>([]);
  const [search, setSearch] = useState('');
  const [found, setFound] = useState<Member[]>([]);
  const [saving, setSaving] = useState(false);
  const [roles, setRoles] = useState<Array<{ id: string; name: string; members: number }>>([]);
  useEffect(() => {
    if (f.eligible_scope !== 'team' || roles.length) return;
    authJson<{ roles: Array<{ id: string; name: string; members: number }> }>('/api/admin/voting/roles').then((r) => setRoles(r.roles)).catch(() => {});
  }, [f.eligible_scope, roles.length]);
  const [error, setError] = useState('');
  const set = (patch: Partial<typeof f>) => setF((p) => ({ ...p, ...patch }));

  useEffect(() => {
    const ids = initial?.eligible_user_ids || [];
    if (!ids.length) return;
    authJson<{ users: Member[] }>(`/api/admin/voting/members?ids=${ids.join(',')}`).then((r) => setSelected(r.users)).catch(() => {});
  }, [initial]);

  useEffect(() => {
    if (f.eligible_scope !== 'custom' || search.trim().length < 2) return setFound([]);
    const h = setTimeout(() => {
      authJson<{ users: Member[] }>(`/api/admin/voting/members?query=${encodeURIComponent(search.trim())}`).then((r) => setFound(r.users)).catch(() => setFound([]));
    }, 250);
    return () => clearTimeout(h);
  }, [search, f.eligible_scope]);

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const payload = {
        ...f,
        starts_at: f.starts_at ? new Date(f.starts_at).toISOString() : '',
        ends_at: f.ends_at ? new Date(f.ends_at).toISOString() : '',
        approval_option_key: f.approval_option_key || null,
        max_choices: f.max_choices === '' ? null : Number(f.max_choices),
        allow_vote_change: !f.is_secret && f.allow_vote_change,
        eligible_user_ids: selected.map((m) => m.id),
      };
      await authJson(initial ? `/api/admin/voting/${initial.id}` : '/api/admin/voting', { method: initial ? 'PATCH' : 'POST', json: payload });
      onSaved();
    } catch (e) {
      setError(err(e instanceof Error ? e.message : ''));
    } finally {
      setSaving(false);
    }
  };

  const optionKeys = f.option_mode === 'custom' ? f.options.map((o, i) => ({ key: o.key || `opt${i + 1}`, label: o.label || `#${i + 1}` })) : [{ key: 'yes', label: 'Pro / For' }];
  const input = 'w-full bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-xl px-4 py-2.5 text-sm font-bold text-stone-700 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 outline-none focus:ring-2 focus:ring-green-500';
  const label = 'block text-[10px] font-black uppercase tracking-widest text-stone-500 dark:text-stone-400 mb-1';
  const check = 'flex items-center gap-2 text-sm font-bold text-stone-700 dark:text-stone-200';
  const select = (key: keyof typeof f, values: string[], prefix: string) => (
    <select value={String(f[key])} onChange={(e) => set({ [key]: e.target.value } as Partial<typeof f>)} className={input}>
      {values.map((v) => <option key={v} value={v}>{(t as Record<string, any>)[`${prefix}${v}`] || v}</option>)}
    </select>
  );

  return (
    <AdminPanel className="p-6 space-y-5">
      <div className="font-black text-lg text-stone-900">{initial ? t.formEdit : t.formCreate}</div>

      <div className="grid md:grid-cols-2 gap-4">
        <label><span className={label}>{t.fBody}</span>{select('body', ['per_rollam', 'general_assembly', 'board'], 'body_')}</label>
        <div />
        <label><span className={label}>{t.fTitle}</span><input className={input} value={f.title} onChange={(e) => set({ title: e.target.value })} /></label>
        <label><span className={label}>{t.fTitleEn}</span><input className={input} value={f.title_en} onChange={(e) => set({ title_en: e.target.value })} /></label>
        <label><span className={label}>{t.fDescription}</span><textarea rows={4} className={input} value={f.description} onChange={(e) => set({ description: e.target.value })} /></label>
        <label><span className={label}>{t.fDescriptionEn}</span><textarea rows={4} className={input} value={f.description_en} onChange={(e) => set({ description_en: e.target.value })} /></label>
        <label><span className={label}>{t.fStarts}</span><input type="datetime-local" className={input} value={f.starts_at} onChange={(e) => set({ starts_at: e.target.value })} /></label>
        <label><span className={label}>{t.fEnds}</span><input type="datetime-local" className={input} value={f.ends_at} onChange={(e) => set({ ends_at: e.target.value })} /></label>
      </div>

      <div className="grid md:grid-cols-3 gap-4 items-end">
        <label>
          <span className={label}>{t.fMode}</span>
          <select className={input} value={f.is_secret ? 'secret' : 'public'} onChange={(e) => set({ is_secret: e.target.value === 'secret', allow_vote_change: e.target.value === 'secret' ? false : f.allow_vote_change })}>
            <option value="secret">{t.modeSecret}</option>
            <option value="public">{t.modePublic}</option>
          </select>
        </label>
        <label>
          <span className={label}>{t.fVoteType}</span>
          <select className={input} value={f.vote_type} onChange={(e) => set({ vote_type: e.target.value as 'single' | 'multiple' | 'ranked', ...(e.target.value !== 'single' ? { option_mode: 'custom', approval_threshold: 'plurality' } : {}) })}>
            {(['single', 'multiple', 'ranked'] as const).map((v) => <option key={v} value={v}>{(t as Record<string, any>)[`type_${v}`] || v}</option>)}
          </select>
        </label>
        {f.vote_type === 'multiple' ? (
          <label><span className={label}>{t.fMaxChoices}</span><input type="number" min={1} max={20} className={input} value={f.max_choices} onChange={(e) => set({ max_choices: e.target.value })} /></label>
        ) : <div />}
      </div>
      <p className="text-xs font-medium text-stone-600 dark:text-stone-300">{f.is_secret ? t.modeSecretHint : t.modePublicHint}</p>
      <div className="flex flex-wrap gap-6">
        {!f.is_secret ? <label className={check}><input type="checkbox" checked={f.allow_vote_change} onChange={(e) => set({ allow_vote_change: e.target.checked })} />{t.fAllowChange}</label> : null}
        <label className={check}><input type="checkbox" checked={f.discussion_enabled} onChange={(e) => set({ discussion_enabled: e.target.checked })} />{t.fDiscussion}</label>
      </div>

      <div className="space-y-2">
        <span className={label}>{t.fAttachments}</span>
        {f.attachments.map((a, i) => (
          <div key={i} className="flex gap-2">
            <input className={input} placeholder={t.attLabel} value={a.label} onChange={(e) => set({ attachments: f.attachments.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} />
            <input className={input} placeholder="https://…" value={a.url} onChange={(e) => set({ attachments: f.attachments.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)) })} />
            <button type="button" onClick={() => set({ attachments: f.attachments.filter((_, j) => j !== i) })} className="px-3 text-stone-500 hover:text-red-600" aria-label={t.delete}><X size={16} /></button>
          </div>
        ))}
        <button type="button" disabled={f.attachments.length >= 20} onClick={() => set({ attachments: [...f.attachments, { label: '', url: '' }] })} className="inline-flex items-center gap-1 text-xs font-black uppercase text-green-700 dark:text-green-400"><Plus size={14} />{t.attAdd}</button>
      </div>

      <div className="space-y-2">
        <span className={label}>{t.fOptions}</span>
        <div className="flex gap-4 text-sm font-bold text-stone-700">
          {(f.vote_type === 'single' ? (['default', 'custom'] as const) : (['custom'] as const)).map((m) => (
            <label key={m} className="flex items-center gap-2">
              <input type="radio" checked={f.option_mode === m} onChange={() => set({ option_mode: m, approval_threshold: m === 'custom' ? 'plurality' : 'simple_majority', approval_option_key: '' })} />
              {m === 'default' ? t.optDefault : t.optCustom}
            </label>
          ))}
        </div>
        {f.option_mode === 'custom' ? (
          <div className="space-y-2">
            {f.options.map((o, i) => (
              <div key={i} className="flex gap-2">
                <input className={input} placeholder={t.optLabel} value={o.label} onChange={(e) => set({ options: f.options.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} />
                <input className={input} placeholder={t.optLabelEn} value={o.label_en || ''} onChange={(e) => set({ options: f.options.map((x, j) => (j === i ? { ...x, label_en: e.target.value } : x)) })} />
                <button type="button" disabled={f.options.length <= 2} onClick={() => set({ options: f.options.filter((_, j) => j !== i) })} className="px-3 text-stone-400 hover:text-red-600 disabled:opacity-30"><X size={16} /></button>
              </div>
            ))}
            <button type="button" disabled={f.options.length >= 20} onClick={() => set({ options: [...f.options, { key: '', label: '', label_en: '' }] })} className="inline-flex items-center gap-1 text-xs font-black uppercase text-green-700"><Plus size={14} />{t.optAdd}</button>
          </div>
        ) : null}
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <label><span className={label}>{t.fThreshold}</span>{select('approval_threshold', f.option_mode === 'custom' ? ['plurality', 'simple_majority', 'two_thirds', 'unanimous'] : ['simple_majority', 'two_thirds', 'unanimous'], 'th_')}</label>
        {f.option_mode === 'custom' && f.approval_threshold !== 'plurality' ? (
          <label><span className={label}>{t.fApprovalOption}</span>
            <select className={input} value={f.approval_option_key} onChange={(e) => set({ approval_option_key: e.target.value })}>
              {optionKeys.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
            </select>
          </label>
        ) : <div />}
        <label><span className={label}>{t.fQuorumType}</span>{select('quorum_type', ['percent', 'absolute', 'none'], 'q_')}</label>
        {f.quorum_type !== 'none' ? (
          <label><span className={label}>{t.fQuorumValue}</span><input type="number" min={0} className={input} value={f.quorum_value} onChange={(e) => set({ quorum_value: e.target.value })} /></label>
        ) : <div />}
      </div>

      <div className="space-y-2">
        <label className="block md:w-1/2"><span className={label}>{t.fScope}</span>{select('eligible_scope', ['members', 'board', 'team', 'custom'], 'scope_')}</label>
        {f.eligible_scope === 'team' ? (
          <label className="block md:w-1/2">
            <span className={label}>{t.fTeam}</span>
            <select className={input} value={f.eligible_role_id} onChange={(e) => set({ eligible_role_id: e.target.value })}>
              <option value="">—</option>
              {roles.map((r) => <option key={r.id} value={r.id}>{r.name} ({r.members})</option>)}
            </select>
          </label>
        ) : null}
        {f.eligible_scope === 'custom' ? (
          <div className="space-y-2">
            <input className={input} placeholder={t.scopeSearch} value={search} onChange={(e) => setSearch(e.target.value)} />
            {found.length ? (
              <div className="border border-stone-100 rounded-xl divide-y divide-stone-100 max-h-48 overflow-y-auto">
                {found.filter((m) => !selected.some((s) => s.id === m.id)).map((m) => (
                  <button key={m.id} type="button" onClick={() => setSelected((s) => [...s, m])} className="w-full text-left px-3 py-2 text-sm font-bold text-stone-700 hover:bg-stone-50">
                    {memberName(m)} <span className="text-stone-400 font-medium">{m.email}</span>
                  </button>
                ))}
              </div>
            ) : null}
            <div className="text-[10px] font-black uppercase tracking-widest text-stone-400">{t.scopeSelected}: {selected.length}</div>
            <div className="flex flex-wrap gap-2">
              {selected.map((m) => (
                <span key={m.id} className="inline-flex items-center gap-1 rounded-lg bg-green-50 text-green-800 px-2 py-1 text-xs font-bold">
                  {memberName(m)}
                  <button type="button" onClick={() => setSelected((s) => s.filter((x) => x.id !== m.id))}><X size={12} /></button>
                </span>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      <div className="grid md:grid-cols-3 gap-4 items-end">
        <label className="flex items-center gap-2 text-sm font-bold text-stone-700">
          <input type="checkbox" checked={f.allow_proxy} onChange={(e) => set({ allow_proxy: e.target.checked })} />{t.fAllowProxy}
        </label>
        {f.allow_proxy ? (
          <>
            <label><span className={label}>{t.fProxyDeadline}</span><input type="number" min={0} max={720} className={input} value={f.proxy_deadline_hours} onChange={(e) => set({ proxy_deadline_hours: e.target.value })} /></label>
            <label><span className={label}>{t.fProxyMax}</span><input type="number" min={0} max={50} className={input} value={f.max_proxies_per_holder} onChange={(e) => set({ max_proxies_per_holder: e.target.value })} /></label>
          </>
        ) : null}
      </div>

      {error ? <div className="text-sm font-bold text-red-600">{error}</div> : null}
      <div className="flex gap-2">
        <button type="button" onClick={save} disabled={saving} className="inline-flex items-center gap-2 rounded-xl px-5 py-3 text-[10px] font-black uppercase tracking-widest bg-green-600 text-white hover:bg-green-700 disabled:opacity-50">
          {saving ? <Loader2 size={14} className="animate-spin" /> : null}{t.save}
        </button>
        <button type="button" onClick={onCancel} className="rounded-xl px-5 py-3 text-[10px] font-black uppercase tracking-widest border border-stone-200 bg-white text-stone-700 hover:bg-stone-50">{t.cancel}</button>
      </div>
    </AdminPanel>
  );
}
