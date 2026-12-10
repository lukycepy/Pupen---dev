'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import InlinePulse from '@/app/components/InlinePulse';
import { useToast } from '@/app/context/ToastContext';
import { CalendarDays, FolderKanban, LogOut, Plus, Send, Users, X } from 'lucide-react';
import Dialog from '@/app/components/ui/Dialog';
import { useSitePageContent } from '@/app/[lang]/components/useSitePageContent';
import { useDictionary } from '@/app/context/DictionaryContext';

export default function ProjectsTab({ lang }: { lang: string }) {
  const dict = useDictionary();
  const t = dict.memberComponents.projectsTab;
  const { showToast } = useToast();
  const { title: pageTitle, html: pageHtml } = useSitePageContent('projekty', lang);
  const [projects, setProjects] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [joinOpen, setJoinOpen] = useState<null | { id: string; title: string }>(null);
  const [joinMessage, setJoinMessage] = useState('');
  const [joinLoading, setJoinLoading] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [createTitle, setCreateTitle] = useState('');
  const [createDescription, setCreateDescription] = useState('');
  const [createTags, setCreateTags] = useState('');
  const [createLoading, setCreateLoading] = useState(false);
  const [view, setView] = useState<'all' | 'mine'>('all');
  const [leaving, setLeaving] = useState<string | null>(null);
  const errText = useCallback((e: any) => {
    const code = String(e?.message || '');
    return (t as Record<string, any>)[`err_${code}`] || code || dict.common.errorGeneric;
  }, [dict.common.errorGeneric, t]);

  const fetchProjects = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error(dict.common.unauthorized);

      const res = await fetch('/api/projects/list', { headers: { Authorization: `Bearer ${token}` } });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || dict.common.requestFailed);
      setProjects(json.projects || []);
    } catch (e: any) {
      showToast(errText(e), 'error');
    } finally {
      setLoading(false);
    }
  }, [dict.common.requestFailed, dict.common.unauthorized, errText, showToast]);

  useEffect(() => {
    fetchProjects();
  }, [fetchProjects]);

  const visibleProjects = useMemo(
    () =>
      (projects || []).filter((p) =>
        view === 'mine'
          ? p.my && (p.my.status === 'approved' || p.my.status === 'pending')
          : ['open', 'in_progress', 'paused'].includes(p.status) || (p.my && p.my.status === 'approved'),
      ),
    [projects, view],
  );

  const leaveProject = async (projectId: string) => {
    setLeaving(projectId);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error(dict.common.unauthorized);
      const res = await fetch('/api/projects/leave', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ projectId }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || dict.common.requestFailed);
      showToast(t.toastLeft, 'success');
      await fetchProjects();
    } catch (e: any) {
      showToast(errText(e), 'error');
    } finally {
      setLeaving(null);
    }
  };

  const statusLabel = (s: string) => (t as Record<string, any>)[`status_${s}`] || s;
  const fmtDate = (d: string | null) => (d ? new Date(d).toLocaleDateString(lang === 'en' ? 'en-GB' : 'cs-CZ') : '');

  const submitJoin = async () => {
    if (!joinOpen) return;
    setJoinLoading(true);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error(dict.common.unauthorized);

      const res = await fetch('/api/projects/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ projectId: joinOpen.id, message: joinMessage.trim() || null }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || dict.common.requestFailed);
      showToast(t.toastRequestSent, 'success');
      setJoinOpen(null);
      setJoinMessage('');
      await fetchProjects();
    } catch (e: any) {
      showToast(errText(e), 'error');
    } finally {
      setJoinLoading(false);
    }
  };

  const submitCreate = async () => {
    if (!createTitle.trim() || !createDescription.trim()) {
      showToast(t.toastFillTitleDesc, 'error');
      return;
    }
    setCreateLoading(true);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error(dict.common.unauthorized);

      const tags = createTags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 12);

      const res = await fetch('/api/projects/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ title: createTitle.trim(), description: createDescription.trim(), tags }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || dict.common.requestFailed);

      showToast(t.toastProjectCreated, 'success');
      setCreateOpen(false);
      setCreateTitle('');
      setCreateDescription('');
      setCreateTags('');
      await fetchProjects();
    } catch (e: any) {
      showToast(errText(e), 'error');
    } finally {
      setCreateLoading(false);
    }
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-500">
      <div className="bg-white p-8 rounded-[3rem] border border-stone-100 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-6">
          <div>
            <h2 className="text-2xl font-black text-stone-900 tracking-tight flex items-center gap-3">
              <FolderKanban className="text-green-600" />
              {t.headerTitle}
            </h2>
            <p className="text-stone-500 font-medium mt-2">{t.headerSubtitle}</p>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl px-4 py-3 text-[10px] font-black uppercase tracking-widest border border-green-200 bg-green-600 text-white hover:bg-green-700 transition"
            >
              <Plus size={16} />
              {t.newProject}
            </button>
            <button
              type="button"
              onClick={fetchProjects}
              className="inline-flex items-center gap-2 rounded-xl px-4 py-3 text-[10px] font-black uppercase tracking-widest border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 transition"
            >
              {t.refresh}
            </button>
          </div>
        </div>
      </div>

      {pageHtml ? (
        <div className="bg-stone-50 border border-stone-100 rounded-[2rem] p-8">
          {pageTitle ? <div className="text-xl font-black text-stone-900 mb-4">{pageTitle}</div> : null}
          <div className="prose prose-stone max-w-none" dangerouslySetInnerHTML={{ __html: pageHtml }} />
        </div>
      ) : null}

      <div className="bg-white p-6 rounded-[3rem] border border-stone-100 shadow-sm">
        <div className="mb-5 flex gap-2" role="tablist" aria-label={t.headerTitle}>
          {(['all', 'mine'] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={`rounded-full px-4 py-2 text-[10px] font-black uppercase tracking-widest border transition ${view === v ? 'bg-stone-900 text-white border-stone-900' : 'bg-white text-stone-600 border-stone-200 hover:border-stone-400'}`}
            >
              {v === 'all' ? t.viewAll : t.viewMine}
            </button>
          ))}
        </div>
        {loading ? (
          <div className="py-16 flex items-center justify-center">
            <InlinePulse className="bg-stone-200" size={18} />
          </div>
        ) : visibleProjects.length === 0 ? (
          <div className="py-16 text-center text-stone-400 font-bold uppercase tracking-widest text-xs">
            {view === 'mine' ? t.emptyMine : t.empty}
          </div>
        ) : (
          <div className="grid md:grid-cols-2 gap-4">
            {visibleProjects.map((p) => {
              const my = p.my as null | { status: string; role: string };
              const joinable = ['open', 'in_progress'].includes(p.status);
              return (
                <div key={p.id} className="bg-stone-50 border border-stone-100 rounded-[2rem] p-6 flex flex-col">
                  <div className="flex flex-wrap items-center gap-2 mb-2">
                    <span className="px-3 py-1 bg-white border border-stone-200 rounded-full text-[9px] font-black uppercase tracking-widest text-stone-600">{statusLabel(p.status)}</span>
                    {my?.status === 'approved' ? (
                      <span className="px-3 py-1 bg-green-100 text-green-800 rounded-full text-[9px] font-black uppercase tracking-widest">{(t as Record<string, any>)[`role_${my.role}`] || t.inTeam}</span>
                    ) : my?.status === 'pending' ? (
                      <span className="px-3 py-1 bg-amber-100 text-amber-800 rounded-full text-[9px] font-black uppercase tracking-widest">{t.pendingBadge}</span>
                    ) : my?.status === 'rejected' ? (
                      <span className="px-3 py-1 bg-stone-200 text-stone-600 rounded-full text-[9px] font-black uppercase tracking-widest">{t.rejectedBadge}</span>
                    ) : null}
                  </div>
                  <div className="font-black text-stone-900 text-lg">{p.title || 'Projekt'}</div>
                  <div className="mt-2 text-stone-600 font-medium leading-relaxed whitespace-pre-line">{p.description || ''}</div>
                  <div className="mt-4 space-y-1 text-xs font-bold text-stone-500">
                    {p.event ? (
                      <div className="flex items-center gap-2"><CalendarDays size={14} aria-hidden />{lang === 'en' && p.event.title_en ? p.event.title_en : p.event.title}{p.event.date ? ` · ${fmtDate(p.event.date)}` : ''}</div>
                    ) : null}
                    <div className="flex items-center gap-2"><Users size={14} aria-hidden />{t.teamCount.replace('{n}', String(p.member_count || 0))}{p.owner ? ` · ${t.lead}: ${p.owner.name}` : ''}</div>
                    {my?.status === 'approved' && Array.isArray(p.team) && p.team.length ? (
                      <div className="text-stone-400 font-medium">{p.team.map((m: any) => m.name).join(', ')}</div>
                    ) : null}
                  </div>
                  {Array.isArray(p.tags) && p.tags.length > 0 && (
                    <div className="mt-4 flex flex-wrap gap-2">
                      {p.tags.slice(0, 10).map((tag: string) => (
                        <span key={tag} className="px-3 py-1 bg-white border border-stone-200 rounded-full text-[9px] font-black uppercase tracking-widest text-stone-500">{tag}</span>
                      ))}
                    </div>
                  )}
                  <div className="mt-5 flex flex-wrap gap-2">
                    {!my || my.status === 'left' || my.status === 'rejected' ? (
                      joinable ? (
                        <button
                          type="button"
                          onClick={() => {
                            setJoinOpen({ id: String(p.id), title: p.title || 'Projekt' });
                            setJoinMessage('');
                          }}
                          className="inline-flex items-center gap-2 rounded-xl px-4 py-3 text-[10px] font-black uppercase tracking-widest border border-green-200 bg-green-600 text-white hover:bg-green-700 transition"
                        >
                          <Send size={16} />
                          {t.join}
                        </button>
                      ) : null
                    ) : my.role !== 'lead' ? (
                      <button
                        type="button"
                        disabled={leaving === p.id}
                        onClick={() => leaveProject(String(p.id))}
                        className="inline-flex items-center gap-2 rounded-xl px-4 py-3 text-[10px] font-black uppercase tracking-widest border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 transition disabled:opacity-50"
                      >
                        <LogOut size={16} />
                        {my.status === 'pending' ? t.withdraw : t.leave}
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {joinOpen && (
        <Dialog
          open={!!joinOpen}
          onClose={() => setJoinOpen(null)}
          overlayClassName="fixed inset-0 z-[10003] flex items-center justify-center p-6 bg-black/60 backdrop-blur-sm"
          panelClassName="relative w-full max-w-lg bg-white rounded-[2.5rem] border border-stone-100 shadow-2xl overflow-hidden"
        >
            <div className="p-6 border-b border-stone-100 flex items-center justify-between">
              <div className="min-w-0">
                <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 mb-1">
                  {t.joinRequest}
                </div>
                <div className="font-black text-stone-900 truncate">{joinOpen.title}</div>
              </div>
              <button
                type="button"
                onClick={() => setJoinOpen(null)}
                className="p-2 rounded-xl hover:bg-stone-50 transition text-stone-400"
                aria-label={dict.common.close}
              >
                <X size={18} />
              </button>
            </div>
            <div className="p-8 space-y-5">
              <div className="bg-stone-50 border border-stone-100 rounded-2xl p-4">
                <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 mb-2">
                  {t.messageOptional}
                </div>
                <textarea
                  value={joinMessage}
                  onChange={(e) => setJoinMessage(e.target.value)}
                  rows={4}
                  className="w-full bg-white border border-stone-200 rounded-xl px-4 py-3 font-bold text-stone-700 outline-none focus:ring-2 focus:ring-green-500 transition resize-none"
                  placeholder={t.messagePlaceholder}
                />
              </div>
              <div className="flex items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={submitJoin}
                  disabled={joinLoading}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl px-4 py-4 text-[10px] font-black uppercase tracking-widest border border-green-200 bg-green-600 text-white hover:bg-green-700 transition disabled:opacity-50"
                >
                  {joinLoading ? <InlinePulse className="bg-white/80" size={14} /> : <Send size={16} />}
                  {dict.common.send}
                </button>
                <button
                  type="button"
                  onClick={() => setJoinOpen(null)}
                  disabled={joinLoading}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl px-4 py-4 text-[10px] font-black uppercase tracking-widest border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 transition disabled:opacity-50"
                >
                  {dict.common.cancel}
                </button>
              </div>
            </div>
        </Dialog>
      )}

      {createOpen && (
        <Dialog
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          overlayClassName="fixed inset-0 z-[10003] flex items-center justify-center p-6 bg-black/60 backdrop-blur-sm"
          panelClassName="relative w-full max-w-2xl bg-white rounded-[2.5rem] border border-stone-100 shadow-2xl overflow-hidden"
        >
            <div className="p-6 border-b border-stone-100 flex items-center justify-between">
              <div className="min-w-0">
                <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 mb-1">
                  {t.newProject}
                </div>
                <div className="font-black text-stone-900 truncate">
                  {t.createTitle}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-2 rounded-xl hover:bg-stone-50 transition text-stone-400"
                aria-label={dict.common.close}
              >
                <X size={18} />
              </button>
            </div>
            <div className="p-8 space-y-4">
              <div className="space-y-1">
                <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 px-1">
                  {t.fieldTitle}
                </div>
                <input
                  value={createTitle}
                  onChange={(e) => setCreateTitle(e.target.value)}
                  className="w-full bg-stone-50 border-none rounded-xl px-6 py-4 font-bold text-stone-700 focus:ring-2 focus:ring-green-500 transition outline-none"
                />
              </div>
              <div className="space-y-1">
                <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 px-1">
                  {t.fieldDescription}
                </div>
                <textarea
                  value={createDescription}
                  onChange={(e) => setCreateDescription(e.target.value)}
                  rows={5}
                  className="w-full bg-stone-50 border-none rounded-xl px-6 py-4 font-bold text-stone-700 focus:ring-2 focus:ring-green-500 transition outline-none resize-none"
                />
              </div>
              <div className="space-y-1">
                <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 px-1">
                  {t.fieldTags}
                </div>
                <input
                  value={createTags}
                  onChange={(e) => setCreateTags(e.target.value)}
                  className="w-full bg-stone-50 border-none rounded-xl px-6 py-4 font-bold text-stone-700 focus:ring-2 focus:ring-green-500 transition outline-none"
                  placeholder={t.tagsPlaceholder}
                />
              </div>

              <div className="flex items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={submitCreate}
                  disabled={createLoading}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl px-4 py-4 text-[10px] font-black uppercase tracking-widest border border-green-200 bg-green-600 text-white hover:bg-green-700 transition disabled:opacity-50"
                >
                  {createLoading ? <InlinePulse className="bg-white/80" size={14} /> : <Plus size={16} />}
                  {t.create}
                </button>
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  disabled={createLoading}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl px-4 py-4 text-[10px] font-black uppercase tracking-widest border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 transition disabled:opacity-50"
                >
                  {dict.common.cancel}
                </button>
              </div>
            </div>
        </Dialog>
      )}
    </div>
  );
}
