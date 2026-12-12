'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  Archive,
  BookOpen,
  Calendar,
  CalendarRange,
  ClipboardCheck,
  Command,
  ExternalLink,
  FileText,
  GraduationCap,
  HelpCircle,
  LayoutDashboard,
  Loader2,
  Newspaper,
  Package,
  Search,
  ShieldCheck,
  User,
} from 'lucide-react';
import Dialog from '@/app/components/ui/Dialog';
import { supabase } from '@/lib/supabase';
import { useDictionary } from '@/app/context/DictionaryContext';
import type { GlobalSearchItem, GlobalSearchItemType, SearchScope } from '@/lib/search/global';

export const OPEN_SEARCH_EVENT = 'pupen:open-search';

/** Otevře globální vyhledávání odkudkoli (tlačítka v hlavičkách). */
export function openGlobalSearch() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(OPEN_SEARCH_EVENT));
}

const ICONS: Record<GlobalSearchItemType | 'admin', React.ComponentType<{ size?: number }>> = {
  page: LayoutDashboard,
  event: Calendar,
  post: Newspaper,
  schedule: CalendarRange,
  document: Archive,
  faq: HelpCircle,
  wiki: BookOpen,
  member_doc: FileText,
  asset: Package,
  tutoring: GraduationCap,
  member_tab: LayoutDashboard,
  checklist: ClipboardCheck,
  loan: Package,
  member: User,
  admin: ShieldCheck,
};

export type PaletteItem = Pick<GlobalSearchItem, 'id' | 'title' | 'subtitle' | 'href' | 'external'> & {
  type: GlobalSearchItemType | 'admin';
  onSelect?: () => void;
  badge?: number;
  icon?: React.ComponentType<{ size?: number }>;
};

async function fetchResults(q: string, lang: string, scope: SearchScope, signal: AbortSignal) {
  const headers: Record<string, string> = {};
  if (scope !== 'public') {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  const url = new URL('/api/search', window.location.origin);
  url.searchParams.set('q', q);
  url.searchParams.set('scope', scope);
  url.searchParams.set('lang', lang);
  const res = await fetch(url.toString(), { headers, signal });
  const json = (await res.json().catch(() => ({}))) as { items?: GlobalSearchItem[]; isAdmin?: boolean };
  return { items: json.items || [], isAdmin: !!json.isAdmin };
}

/** Navigace na výsledek: stejná stránka + jiný hash → hashchange (přepnutí záložky). */
export function navigateToHref(router: ReturnType<typeof useRouter>, href: string, external?: boolean) {
  if (external || /^https?:\/\//i.test(href)) {
    window.open(href, '_blank', 'noopener,noreferrer');
    return;
  }
  const [path, hash] = href.split('#');
  if (hash && path === window.location.pathname) {
    window.location.hash = hash;
    return;
  }
  router.push(href);
}

/**
 * Čistá paleta příkazů: šipky, Enter, Esc. `localItems` (např. admin záložky) se filtrují na klientu,
 * výsledky serveru se doplní z `/api/search?scope=…`.
 */
export function CommandPaletteDialog({
  open,
  onClose,
  lang,
  scope,
  localItems = [],
  localGroupTitle,
  placeholder,
}: {
  open: boolean;
  onClose: () => void;
  lang: string;
  scope: SearchScope;
  localItems?: PaletteItem[];
  localGroupTitle?: string;
  placeholder?: string;
}) {
  const dict = useDictionary() as unknown as { globalSearch: Record<string, any> };
  const t = dict.globalSearch;
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(false);
  const [remote, setRemote] = useState<GlobalSearchItem[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActive(0);
    setRemote([]);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    if (q.length < 2) {
      setRemote([]);
      setLoading(false);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    const h = window.setTimeout(() => {
      fetchResults(q, lang, scope, ctrl.signal)
        .then((r) => {
          setRemote(r.items);
          setIsAdmin(r.isAdmin);
          setActive(0);
        })
        .catch(() => {})
        .finally(() => {
          if (!ctrl.signal.aborted) setLoading(false);
        });
    }, 160);
    return () => {
      ctrl.abort();
      window.clearTimeout(h);
    };
  }, [lang, open, query, scope]);

  const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  const sections = useMemo(() => {
    const q = norm(query.trim());
    const local = q ? localItems.filter((it) => norm(`${it.title} ${it.subtitle || ''}`).includes(q)) : localItems;
    const out: Array<{ title: string; items: PaletteItem[] }> = [];
    if (local.length) out.push({ title: localGroupTitle || t.modules, items: local.slice(0, q ? 8 : 40) });
    const groups = new Map<string, PaletteItem[]>();
    for (const it of remote) {
      const key = String(it.type);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(it);
    }
    for (const [type, items] of groups) out.push({ title: t.groups?.[type] || type, items });
    if (isAdmin && scope !== 'admin' && q.length >= 2) {
      out.push({ title: 'Pupen Control', items: [{ id: 'admin', type: 'admin', title: t.openAdmin, href: `/${lang}/admin/dashboard` }] });
    }
    return out;
  }, [isAdmin, lang, localGroupTitle, localItems, query, remote, scope, t]);

  const flat = useMemo(() => sections.flatMap((s) => s.items), [sections]);

  const select = useCallback(
    (it: PaletteItem | undefined) => {
      if (!it) return;
      onClose();
      if (it.onSelect) it.onSelect();
      else navigateToHref(router, it.href, it.external);
    },
    [onClose, router],
  );

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => Math.min(flat.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (flat[active]) select(flat[active]);
      else if (query.trim().length >= 2 && scope === 'public') {
        onClose();
        router.push(`/${lang}/hledat?q=${encodeURIComponent(query.trim())}`);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-idx="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  if (!open) return null;

  const ph = placeholder || (scope === 'admin' ? t.placeholderAdmin : scope === 'member' ? t.placeholderMember : t.placeholder);
  let idx = -1;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      overlayClassName="fixed inset-0 z-[10001] flex items-start justify-center p-4 sm:p-8 bg-black/50 dark:bg-black/70"
      panelClassName="relative w-full max-w-2xl bg-white dark:bg-black rounded-[2rem] border-2 border-black dark:border-white overflow-hidden animate-in fade-in zoom-in-95 duration-200"
    >
      <div className="p-5 border-b-2 border-black dark:border-white flex items-center gap-3">
        <div className="hidden sm:flex w-10 h-10 bg-green-50 dark:bg-green-950 rounded-2xl border-2 border-green-600 dark:border-green-500 items-center justify-center text-green-600 dark:text-green-500 shrink-0">
          <Command size={18} />
        </div>
        <div className="flex-grow relative">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500" size={18} />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
            placeholder={ph}
            role="combobox"
            aria-expanded="true"
            aria-controls="pupen-palette-list"
            aria-activedescendant={flat[active] ? `pupen-palette-${active}` : undefined}
            aria-label={t.button}
            className="w-full bg-white dark:bg-black border-2 border-black dark:border-white rounded-2xl pl-12 pr-10 py-4 font-bold text-black dark:text-white placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:ring-2 focus:ring-green-500 transition outline-none"
          />
          {loading ? <Loader2 size={16} className="absolute right-4 top-1/2 -translate-y-1/2 animate-spin text-green-600" /> : null}
        </div>
        <kbd className="text-[10px] font-black uppercase tracking-widest text-stone-400 dark:text-stone-500 hidden sm:block">Esc</kbd>
      </div>

      <div ref={listRef} id="pupen-palette-list" role="listbox" className="max-h-[60dvh] overflow-y-auto overscroll-contain p-3">
        {flat.length === 0 ? (
          <div className="p-10 text-center text-stone-400 dark:text-stone-500 font-bold text-xs">
            {query.trim().length < 2 ? (
              <>
                <div className="uppercase tracking-widest">{t.minChars}</div>
                <div className="mt-2 normal-case font-medium">{t.hint}</div>
              </>
            ) : loading ? (
              <span className="uppercase tracking-widest">{t.searching}</span>
            ) : (
              <span className="uppercase tracking-widest">{t.noResults}</span>
            )}
          </div>
        ) : (
          sections.map((s) => (
            <div key={s.title} className="mb-2">
              <div className="px-3 pt-2 pb-1 text-[10px] font-black uppercase tracking-widest text-stone-400 dark:text-stone-500">{s.title}</div>
              <div className="space-y-1">
                {s.items.map((it) => {
                  idx += 1;
                  const i = idx;
                  const Icon = it.icon || ICONS[it.type] || FileText;
                  return (
                    <button
                      key={`${s.title}-${it.id}`}
                      id={`pupen-palette-${i}`}
                      data-idx={i}
                      role="option"
                      aria-selected={i === active}
                      type="button"
                      onMouseEnter={() => setActive(i)}
                      onClick={() => select(it)}
                      className={`w-full flex items-center gap-4 p-3 rounded-2xl text-left transition ${
                        i === active
                          ? 'bg-green-50 dark:bg-green-950 border-2 border-green-600 dark:border-green-500'
                          : 'bg-white dark:bg-black border-2 border-transparent hover:border-black dark:hover:border-white'
                      }`}
                    >
                      <div className="w-9 h-9 rounded-xl bg-white dark:bg-black border-2 border-black dark:border-white flex items-center justify-center text-green-600 dark:text-green-500 shrink-0">
                        <Icon size={16} />
                      </div>
                      <div className="min-w-0 flex-grow">
                        <div className="font-black text-black dark:text-white truncate">{it.title}</div>
                        {it.subtitle ? <div className="text-xs font-medium text-stone-500 dark:text-stone-400 truncate">{it.subtitle}</div> : null}
                      </div>
                      {typeof it.badge === 'number' ? (
                        <span className={`shrink-0 px-2.5 py-1 rounded-full text-[10px] font-black ${it.badge > 0 ? 'bg-amber-500 text-white' : 'bg-stone-100 text-stone-500 dark:bg-stone-900 dark:text-stone-400'}`}>{it.badge}</span>
                      ) : null}
                      {it.external ? <ExternalLink size={14} className="shrink-0 text-stone-400" /> : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>

      <div className="p-4 border-t-2 border-black dark:border-white text-[10px] font-black uppercase tracking-widest text-stone-400 dark:text-stone-500 flex items-center justify-between gap-3">
        <span>{t.navigate}</span>
        <span className="hidden sm:inline">Ctrl+K / ⌘K</span>
      </div>
    </Dialog>
  );
}

/**
 * Globální paleta pro veřejný web a /clen (admin má vlastní, rozšířenou AdminCommandPalette).
 * Otevírá se zkratkou Ctrl+K / ⌘K nebo událostí OPEN_SEARCH_EVENT.
 */
export default function GlobalCommandPalette({ lang }: { lang: string }) {
  const pathname = usePathname() || '';
  const [open, setOpen] = useState(false);
  const isAdmin = /^\/(cs|en)\/admin(\/|$)/.test(pathname);
  const scope: SearchScope = /^\/(cs|en)\/clen(\/|$)/.test(pathname) ? 'member' : 'public';

  useEffect(() => {
    if (isAdmin) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(true);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener('keydown', onKey);
    window.addEventListener(OPEN_SEARCH_EVENT, onOpen);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener(OPEN_SEARCH_EVENT, onOpen);
    };
  }, [isAdmin]);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  if (isAdmin) return null;
  return <CommandPaletteDialog open={open} onClose={() => setOpen(false)} lang={lang} scope={scope} />;
}

/** Tlačítko „Hledat (Ctrl+K)“ do hlaviček. */
export function SearchTriggerButton({ className, compact }: { className?: string; compact?: boolean }) {
  const dict = useDictionary() as unknown as { globalSearch: Record<string, string> };
  const t = dict.globalSearch;
  return (
    <button
      type="button"
      onClick={openGlobalSearch}
      aria-label={`${t.button} (${t.shortcut})`}
      title={`${t.button} (${t.shortcut})`}
      className={
        className ||
        'inline-flex h-10 items-center gap-2 rounded-2xl border-2 border-black bg-white px-3 font-bold text-black transition hover:border-green-600 hover:bg-green-50 hover:text-green-600 dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500 dark:hover:bg-green-950 dark:hover:text-green-500'
      }
    >
      <Search size={16} />
      {compact ? null : <span className="hidden lg:inline text-sm">{t.button}</span>}
      {compact ? null : <kbd className="hidden xl:inline text-[10px] font-black uppercase tracking-widest opacity-50">Ctrl K</kbd>}
    </button>
  );
}
