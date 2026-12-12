'use client';

import React from 'react';
import { useParams } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { useQuery } from '@tanstack/react-query';
import {
  Calendar,
  CalendarDays,
  CalendarPlus,
  AlertCircle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileText,
  MapPin,
  Info,
  List,
  Search,
  X,
} from 'lucide-react';
import Skeleton from '../components/Skeleton';
import { useDictionary } from '@/app/context/DictionaryContext';

import { getDictionary } from '@/lib/get-dictionary';
import { useSitePageContent } from '@/app/[lang]/components/useSitePageContent';
import {
  type ScheduleItem,
  type ScheduleStatus,
  buildIcs,
  coversDay,
  createMatcher,
  dayKey,
  downloadIcs,
  endKey,
  getStatus,
  keyFromParts,
  todayPrague,
} from '@/lib/schedule/public-utils';

const CATEGORY_STYLE: Record<string, { badge: string; bar: string }> = {
  exam: { badge: 'bg-red-100 text-red-700 border-red-200', bar: 'bg-red-500' },
  state_exam: { badge: 'bg-rose-100 text-rose-700 border-rose-200', bar: 'bg-rose-500' },
  holiday: { badge: 'bg-blue-100 text-blue-700 border-blue-200', bar: 'bg-blue-500' },
  event: { badge: 'bg-green-100 text-green-700 border-green-200', bar: 'bg-green-500' },
  teaching: { badge: 'bg-emerald-100 text-emerald-700 border-emerald-200', bar: 'bg-emerald-500' },
  deadline: { badge: 'bg-amber-100 text-amber-700 border-amber-200', bar: 'bg-amber-500' },
  admission: { badge: 'bg-orange-100 text-orange-700 border-orange-200', bar: 'bg-orange-500' },
  graduation: { badge: 'bg-violet-100 text-violet-700 border-violet-200', bar: 'bg-violet-500' },
  scholarship: { badge: 'bg-yellow-100 text-yellow-800 border-yellow-200', bar: 'bg-yellow-500' },
  consultation: { badge: 'bg-cyan-100 text-cyan-700 border-cyan-200', bar: 'bg-cyan-500' },
  other: { badge: 'bg-stone-100 text-stone-700 border-stone-200', bar: 'bg-stone-400' },
};
const catStyle = (c?: string | null) => CATEGORY_STYLE[c || 'other'] || CATEGORY_STYLE.other;

/** Klíč offline zálohy harmonogramu (čte ho i statická stránka /offline). */
const SCHEDULE_CACHE_KEY = 'pupen_schedule_cache_v1';

const OTHER_FACULTIES = ['PEF', 'TF', 'FLD', 'FZP', 'FTZ', 'IVP'];

const fill = (tpl: string | undefined, vars: Record<string, string | number>) =>
  String(tpl || '').replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));

export default function HarmonogramPage() {
  const params = useParams();
  const lang = (params?.lang as string) || 'cs';
  const page = useSitePageContent('harmonogram', lang);
  const [dict, setDict] = React.useState<any>(null);

  React.useEffect(() => {
    let isMounted = true;
    getDictionary(lang).then((d) => {
      if (isMounted) setDict(d.schedule);
    });
    return () => {
      isMounted = false;
    };
  }, [lang]);

  const offlineDict = (useDictionary() as unknown as { offlineSchedule: { banner: string; savedAt: string } }).offlineSchedule;
  // Offline fallback: naposledy načtený harmonogram z localStorage (kampus bez signálu).
  const [cachedAt, setCachedAt] = React.useState<string | null>(null);
  const { data: schedule = [], isLoading } = useQuery({
    queryKey: ['public_schedule'],
    queryFn: async () => {
      const fromCache = () => {
        try {
          const raw = window.localStorage.getItem(SCHEDULE_CACHE_KEY);
          const c = raw ? (JSON.parse(raw) as { savedAt?: string; items?: ScheduleItem[] }) : null;
          if (c && Array.isArray(c.items)) {
            setCachedAt(c.savedAt || '');
            return c.items;
          }
        } catch {}
        return null;
      };
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        const c = fromCache();
        if (c) return c;
      }
      try {
        const { data, error } = await supabase
          .from('academic_schedule')
          .select('*')
          .eq('is_active', true)
          .order('start_date', { ascending: true });
        if (error) throw error;
        const rows = (data || []) as ScheduleItem[];
        try {
          window.localStorage.setItem(SCHEDULE_CACHE_KEY, JSON.stringify({ savedAt: new Date().toISOString(), items: rows }));
        } catch {}
        setCachedAt(null);
        return rows;
      } catch (e) {
        const c = fromCache();
        if (c) return c;
        throw e;
      }
    },
  });

  const today = React.useMemo(() => todayPrague(), []);
  const [scopeFilter, setScopeFilter] = React.useState<string>('default');
  const [formFilter, setFormFilter] = React.useState<string>('all');
  const [view, setView] = React.useState<'list' | 'calendar'>('list');
  const [query, setQuery] = React.useState('');
  // Předvyplnění hledání z odkazu (např. z globálního vyhledávání: /harmonogram?q=…)
  React.useEffect(() => {
    try {
      const q = new URLSearchParams(window.location.search).get('q');
      if (q) {
        setQuery(q.slice(0, 80));
        setShowPast(true);
      }
    } catch {}
  }, []);
  const [showPast, setShowPast] = React.useState(false);
  const [detail, setDetail] = React.useState<ScheduleItem | null>(null);
  const [month, setMonth] = React.useState(() => ({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) - 1 }));
  const [selectedDay, setSelectedDay] = React.useState<string>(today);
  const otherActive = OTHER_FACULTIES.includes(scopeFilter);

  const titleOf = React.useCallback((it: ScheduleItem) => (lang === 'en' && it.title_en ? it.title_en : it.title), [lang]);
  const descOf = (it: ScheduleItem) => (lang === 'en' && it.description_en ? it.description_en : it.description) || '';
  const scopeLabel = (sc?: string | null) => dict?.scopes?.[sc || 'CZU'] || sc || 'CZU';
  const catLabel = (c?: string | null) => dict?.categories?.[c || 'other'] || dict?.categories?.other || c;

  const filtered = React.useMemo(() => {
    const matcher = createMatcher(query);
    return schedule.filter((it) => {
      const sc = it.scope || 'CZU';
      const okScope =
        scopeFilter === 'all' ? true : scopeFilter === 'default' ? sc === 'CZU' || sc === 'FAPPZ' : sc === scopeFilter;
      const fm = it.study_form || 'all';
      const okForm = formFilter === 'all' || fm === 'all' || fm === formFilter;
      if (!okScope || !okForm) return false;
      if (!matcher) return true;
      const hay = [
        it.title,
        it.title_en,
        it.description,
        it.description_en,
        it.category,
        dict?.categories?.[it.category || 'other'],
        sc,
        dict?.scopes?.[sc],
        it.source_document,
        it.location,
        it.location?.replace(/\s+/g, ''),
        it.academic_year,
      ]
        .filter(Boolean)
        .join(' | ');
      return matcher(hay);
    });
  }, [schedule, scopeFilter, formFilter, query, dict]);

  const { upcoming, past } = React.useMemo(() => {
    const up: ScheduleItem[] = [];
    const pa: ScheduleItem[] = [];
    for (const it of filtered) (endKey(it) < today ? pa : up).push(it);
    up.sort((a, b) => dayKey(a.start_date).localeCompare(dayKey(b.start_date)) || endKey(a).localeCompare(endKey(b)));
    pa.sort((a, b) => endKey(b).localeCompare(endKey(a)) || dayKey(b.start_date).localeCompare(dayKey(a.start_date)));
    return { upcoming: up, past: pa };
  }, [filtered, today]);

  const locale = lang === 'cs' ? 'cs-CZ' : 'en-GB';
  const fmtDate = (key: string, o: Intl.DateTimeFormatOptions) => new Date(`${key}T12:00:00Z`).toLocaleDateString(locale, { timeZone: 'UTC', ...o });
  const fmtRange = (start: string, end?: string | null) => {
    const s = dayKey(start);
    const e = end ? dayKey(end) : s;
    const full: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' };
    if (e === s) return fmtDate(s, full);
    const sameYear = s.slice(0, 4) === e.slice(0, 4);
    const sameMonth = sameYear && s.slice(5, 7) === e.slice(5, 7);
    if (sameMonth && lang === 'cs') return `${Number(s.slice(8, 10))}.–${fmtDate(e, full)}`;
    return `${fmtDate(s, { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) })} – ${fmtDate(e, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  };

  const plural = (n: number, forms?: { one?: string; few?: string; many?: string }) => {
    const f = forms || {};
    const tpl = n === 1 ? f.one : lang === 'cs' && n >= 2 && n <= 4 ? f.few : f.many;
    return fill(tpl, { n });
  };
  const statusText = (st: ScheduleStatus) =>
    st.kind === 'ongoing'
      ? dict.ongoing
      : st.kind === 'today'
        ? dict.startsToday
        : st.kind === 'past'
          ? dict.pastLabel
          : plural(st.days, dict.daysLeft);
  const statusClass = (st: ScheduleStatus) =>
    st.kind === 'ongoing' || st.kind === 'today'
      ? 'bg-green-600 text-white border-green-600'
      : st.kind === 'past'
        ? 'bg-stone-100 text-stone-400 border-stone-200'
        : st.days <= 7
          ? 'bg-amber-50 text-amber-700 border-amber-200'
          : 'bg-white text-stone-500 border-stone-200';

  const exportIcs = (it: ScheduleItem) => {
    const parts = [
      `${dict.detail?.scope}: ${scopeLabel(it.scope)}`,
      `${dict.detail?.category}: ${catLabel(it.category)}`,
      it.study_form && it.study_form !== 'all' ? `${dict.detail?.studyForm}: ${dict.studyForms?.[it.study_form] || it.study_form}` : '',
      descOf(it),
      it.source_document ? `${dict.detail?.source}: ${it.source_document}` : '',
    ].filter(Boolean);
    const url = typeof window !== 'undefined' ? `${window.location.origin}/${lang}/harmonogram` : undefined;
    downloadIcs(titleOf(it), buildIcs(it, { title: titleOf(it), description: parts.join('\n'), url }));
  };

  // Escape zavře detail
  React.useEffect(() => {
    if (!detail) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setDetail(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [detail]);

  // ---------------------------------------------------------------- kalendář
  const calendarCells = React.useMemo(() => {
    const first = new Date(Date.UTC(month.y, month.m, 1));
    const offset = (first.getUTCDay() + 6) % 7;
    const daysInMonth = new Date(Date.UTC(month.y, month.m + 1, 0)).getUTCDate();
    const total = Math.ceil((offset + daysInMonth) / 7) * 7;
    return Array.from({ length: total }, (_, i) => {
      const d = new Date(Date.UTC(month.y, month.m, 1 - offset + i));
      const key = keyFromParts(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
      return { key, day: d.getUTCDate(), inMonth: d.getUTCMonth() === month.m, weekday: i % 7 };
    });
  }, [month]);
  const eventsForDay = React.useCallback(
    (key: string) =>
      filtered
        .filter((it) => coversDay(it, key))
        .sort((a, b) => dayKey(a.start_date).localeCompare(dayKey(b.start_date)) || endKey(a).localeCompare(endKey(b))),
    [filtered],
  );
  const weekdayNames = React.useMemo(
    // 2024-01-01 je pondělí
    () => Array.from({ length: 7 }, (_, i) => new Date(Date.UTC(2024, 0, 1 + i)).toLocaleDateString(locale, { weekday: 'short', timeZone: 'UTC' })),
    [locale],
  );
  const shiftMonth = (delta: number) =>
    setMonth(({ y, m }) => {
      const d = new Date(Date.UTC(y, m + delta, 1));
      return { y: d.getUTCFullYear(), m: d.getUTCMonth() };
    });
  const goToKey = (key: string) => {
    setMonth({ y: Number(key.slice(0, 4)), m: Number(key.slice(5, 7)) - 1 });
    setSelectedDay(key);
  };
  const firstHit = query.trim() ? upcoming[0] || past[past.length - 1] : undefined;
  const firstHitKey = firstHit ? (dayKey(firstHit.start_date) < today && endKey(firstHit) >= today ? today : dayKey(firstHit.start_date)) : null;

  const chip = (active: boolean) =>
    `px-3 py-1 rounded-full text-[11px] leading-5 font-black uppercase tracking-wider border transition whitespace-nowrap ${
      active ? 'bg-stone-900 text-white border-stone-900' : 'bg-white text-stone-500 border-stone-200 hover:border-green-400 hover:text-green-700'
    }`;
  const badge = 'inline-block px-2 py-0.5 rounded-full text-[10px] leading-4 font-black uppercase tracking-wider border';

  if (!dict) return null;

  const renderCard = (it: ScheduleItem, muted = false) => {
    const st = getStatus(it, today);
    const title = titleOf(it);
    return (
      <div
        key={it.id}
        onClick={() => setDetail(it)}
        className={`group cursor-pointer bg-white px-4 py-3 md:px-5 rounded-2xl border shadow-sm hover:shadow-md hover:border-green-200 transition grid grid-cols-[1fr_auto] md:grid-cols-[9.5rem_1fr_auto] items-center gap-x-4 gap-y-1.5 ${
          st.kind === 'ongoing' || st.kind === 'today' ? 'border-green-300 ring-1 ring-green-200' : 'border-stone-100'
        } ${muted ? 'opacity-60 hover:opacity-100' : ''}`}
      >
        <div className="col-span-2 md:col-span-1 flex md:flex-col items-center md:items-start gap-2 md:gap-1">
          <div className="font-black text-stone-900 text-sm leading-tight">{fmtRange(it.start_date, it.end_date)}</div>
          <span className={`${badge} ${statusClass(st)}`}>{statusText(st)}</span>
        </div>
        <div className="min-w-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setDetail(it);
            }}
            className="block text-left font-bold text-stone-900 leading-snug group-hover:text-green-700 transition focus:outline-none focus-visible:underline"
          >
            {title}
          </button>
          <div className="flex flex-wrap items-center gap-1 mt-1">
            <span className={`${badge} ${it.scope === 'FAPPZ' ? 'bg-lime-100 text-lime-800 border-lime-300' : (it.scope || 'CZU') === 'CZU' ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-sky-50 text-sky-700 border-sky-200'}`}>
              {scopeLabel(it.scope)}
            </span>
            <span className={`${badge} ${catStyle(it.category).badge}`}>{catLabel(it.category)}</span>
            {it.study_form && it.study_form !== 'all' && (
              <span className={`${badge} border-stone-200 text-stone-500 font-bold`}>{dict.studyForms?.[it.study_form]}</span>
            )}
            {it.location ? (
              <span className="inline-flex items-center gap-1 min-w-0 max-w-full text-[11px] font-semibold text-stone-400" title={`${dict.locationLabel}: ${it.location}`}>
                <MapPin size={11} className="shrink-0" aria-hidden="true" />
                <span className="sr-only">{dict.locationLabel}:</span>
                <span className="truncate">{it.location}</span>
              </span>
            ) : null}
          </div>
        </div>
        <div className="flex items-center gap-1 row-start-2 col-start-2 md:row-start-auto md:col-start-auto">
          <button
            type="button"
            aria-label={fill(dict.icsAria, { title })}
            title={dict.addToCalendar}
            onClick={(e) => {
              e.stopPropagation();
              exportIcs(it);
            }}
            className="w-9 h-9 rounded-xl flex items-center justify-center text-stone-400 hover:bg-green-50 hover:text-green-700 transition"
          >
            <CalendarPlus size={17} />
          </button>
          <button
            type="button"
            aria-label={fill(dict.detailAria, { title })}
            title={dict.detail?.title}
            onClick={(e) => {
              e.stopPropagation();
              setDetail(it);
            }}
            className="w-9 h-9 rounded-xl flex items-center justify-center bg-stone-50 text-stone-400 group-hover:bg-green-50 group-hover:text-green-700 transition"
          >
            <Info size={17} />
          </button>
        </div>
      </div>
    );
  };

  const emptyBox = (text: string) => (
    <div className="bg-white p-10 rounded-2xl text-center border border-dashed border-stone-200">
      <p className="text-stone-400 text-sm font-bold uppercase tracking-widest">{text}</p>
    </div>
  );

  const selectedEvents = eventsForDay(selectedDay);
  const detailStatus = detail ? getStatus(detail, today) : null;

  return (
    <div className="min-h-screen bg-stone-50 pt-24 pb-32">
      <div className="max-w-4xl mx-auto px-4 sm:px-6">
        {page.html ? (
          <div className="bg-white border border-stone-100 rounded-[2.5rem] p-8 md:p-10 shadow-sm mb-8">
            {page.title ? <div className="text-2xl md:text-4xl font-black text-stone-900 tracking-tight mb-6">{page.title}</div> : null}
            <div className="prose prose-stone max-w-none" dangerouslySetInnerHTML={{ __html: page.html }} />
          </div>
        ) : null}
        {cachedAt !== null ? (
          <div role="status" className="mb-6 flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-bold text-amber-800">
            <AlertCircle size={16} className="shrink-0" />
            <span>
              {offlineDict.banner}
              {cachedAt ? ` (${offlineDict.savedAt} ${new Date(cachedAt).toLocaleString(lang === 'en' ? 'en-GB' : 'cs-CZ')})` : ''}
            </span>
          </div>
        ) : null}
        <header className="text-center mb-10">
          <div className="inline-flex p-3 bg-green-100 text-green-600 rounded-2xl mb-5">
            <Calendar size={32} />
          </div>
          <h1 className="text-4xl md:text-6xl font-black text-stone-900 tracking-tighter mb-3">{dict.title}</h1>
          <p className="text-stone-500 text-lg font-medium">{dict.subtitle}</p>
        </header>

        <div className="bg-white border border-stone-100 rounded-2xl shadow-sm mb-6 divide-y divide-stone-100">
          <div className="flex items-center gap-2 px-3 py-2.5 md:px-4">
            <label className="relative flex-1 min-w-0">
              <span className="sr-only">{dict.searchLabel}</span>
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={dict.searchPlaceholder}
                className="w-full rounded-full border border-stone-200 bg-stone-50 pl-9 pr-9 py-1.5 text-sm text-stone-800 placeholder:text-stone-400 focus:bg-white focus:border-green-400 focus:outline-none focus:ring-2 focus:ring-green-100"
              />
              {query ? (
                <button
                  type="button"
                  aria-label={dict.searchClear}
                  onClick={() => setQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-full text-stone-400 hover:text-stone-700"
                >
                  <X size={14} />
                </button>
              ) : null}
            </label>
            <div role="group" aria-label={dict.viewLabel} className="shrink-0 inline-flex rounded-full border border-stone-200 bg-stone-50 p-0.5">
              {(
                [
                  ['list', dict.viewList, List],
                  ['calendar', dict.viewCalendar, CalendarDays],
                ] as const
              ).map(([k, label, Icon]) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={view === k}
                  onClick={() => setView(k)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] leading-5 font-black uppercase tracking-wider transition ${
                    view === k ? 'bg-stone-900 text-white' : 'text-stone-500 hover:text-green-700'
                  }`}
                >
                  <Icon size={13} />
                  <span className="hidden sm:inline">{label}</span>
                  <span className="sr-only sm:hidden">{label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="px-3 py-2.5 md:px-4 flex flex-col gap-2 lg:flex-row lg:items-start lg:gap-0">
            <div className="flex items-start gap-3 min-w-0">
              <span className="shrink-0 w-24 lg:w-auto pt-1.5 text-[10px] font-black uppercase tracking-widest text-stone-400">{dict.scopeLabel}</span>
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                {[
                  ['default', dict.scopeFilters?.default],
                  ['CZU', dict.scopes?.CZU || 'ČZU'],
                  ['FAPPZ', dict.scopes?.FAPPZ || 'FAPPZ'],
                  ['all', dict.scopeFilters?.all],
                ].map(([k, label]) => (
                  <button key={k} type="button" onClick={() => setScopeFilter(k as string)} className={chip(scopeFilter === k)}>
                    {label}
                  </button>
                ))}
                <select
                  aria-label={dict.scopeFilters?.otherFaculties}
                  value={otherActive ? scopeFilter : ''}
                  onChange={(e) => setScopeFilter(e.target.value || 'default')}
                  className={`${chip(otherActive)} cursor-pointer appearance-none pr-3 outline-none focus-visible:ring-2 focus-visible:ring-green-400`}
                >
                  <option value="">{dict.scopeFilters?.otherFaculties} ▾</option>
                  {OTHER_FACULTIES.map((sc) => (
                    <option key={sc} value={sc}>
                      {dict.scopes?.[sc] || sc}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex items-start gap-3 min-w-0 lg:border-l lg:border-stone-200 lg:ml-4 lg:pl-4">
              <span className="shrink-0 w-24 lg:w-auto pt-1.5 text-[10px] font-black uppercase tracking-widest text-stone-400">{dict.studyFormLabel}</span>
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                {['all', 'full_time', 'combined'].map((k) => (
                  <button key={k} type="button" onClick={() => setFormFilter(k)} className={chip(formFilter === k)}>
                    {dict.studyForms?.[k] || k}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {query.trim() && !isLoading ? (
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4 px-1 text-xs font-bold text-stone-500">
            <span aria-live="polite">{fill(dict.searchResults, { count: filtered.length })}</span>
            {view === 'calendar' && firstHitKey ? (
              <button type="button" onClick={() => goToKey(firstHitKey)} className="text-green-700 hover:underline">
                {fill(dict.jumpToFirst, { month: fmtDate(firstHitKey, { month: 'long', year: 'numeric' }) })} →
              </button>
            ) : null}
          </div>
        ) : null}

        {isLoading ? (
          <div className="space-y-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="bg-white px-5 py-4 rounded-2xl border border-stone-100 flex items-center gap-4">
                <Skeleton className="h-5 w-32 rounded-lg" />
                <div className="flex-grow space-y-2">
                  <Skeleton className="h-5 w-2/3 rounded-xl" />
                  <Skeleton className="h-4 w-28 rounded-full" />
                </div>
                <Skeleton className="h-9 w-9 rounded-xl" />
              </div>
            ))}
          </div>
        ) : view === 'list' ? (
          filtered.length === 0 ? (
            emptyBox(schedule.length ? dict.filteredEmpty : dict.empty)
          ) : (
            <div>
              <h2 className="text-[11px] font-black uppercase tracking-widest text-stone-400 mb-2 px-1">
                {fill(dict.upcomingTitle, { count: upcoming.length })}
              </h2>
              <div className="space-y-2">{upcoming.length ? upcoming.map((it) => renderCard(it)) : emptyBox(dict.noUpcoming)}</div>

              {past.length ? (
                <div className="mt-8">
                  <button
                    type="button"
                    aria-expanded={showPast || !!query.trim()}
                    onClick={() => setShowPast((v) => !v)}
                    className="w-full flex items-center gap-3 text-[11px] font-black uppercase tracking-widest text-stone-400 hover:text-stone-600 transition"
                  >
                    <span className="h-px flex-1 bg-stone-200" />
                    <span className="inline-flex items-center gap-1.5">
                      {fill(dict.pastTitle, { count: past.length })}
                      <ChevronDown size={14} className={`transition ${showPast || query.trim() ? 'rotate-180' : ''}`} />
                    </span>
                    <span className="h-px flex-1 bg-stone-200" />
                  </button>
                  {showPast || query.trim() ? <div className="space-y-2 mt-3">{past.map((it) => renderCard(it, true))}</div> : null}
                </div>
              ) : null}
            </div>
          )
        ) : (
          <div className="space-y-4">
            <div className="bg-white border border-stone-100 rounded-2xl shadow-sm p-2 sm:p-4">
              <div className="flex items-center justify-between gap-2 mb-2 px-1">
                <h2 className="font-black text-stone-900 capitalize">{fmtDate(keyFromParts(month.y, month.m, 1), { month: 'long', year: 'numeric' })}</h2>
                <div className="flex items-center gap-1">
                  <button type="button" aria-label={dict.prevMonth} onClick={() => shiftMonth(-1)} className="w-8 h-8 rounded-full flex items-center justify-center text-stone-500 hover:bg-stone-100">
                    <ChevronLeft size={16} />
                  </button>
                  <button type="button" onClick={() => goToKey(today)} className={chip(false)}>
                    {dict.todayBtn}
                  </button>
                  <button type="button" aria-label={dict.nextMonth} onClick={() => shiftMonth(1)} className="w-8 h-8 rounded-full flex items-center justify-center text-stone-500 hover:bg-stone-100">
                    <ChevronRight size={16} />
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-7 text-center text-[10px] font-black uppercase tracking-widest text-stone-400 pb-1">
                {weekdayNames.map((w) => (
                  <div key={w}>{w}</div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-px bg-stone-100 rounded-xl overflow-hidden border border-stone-100">
                {calendarCells.map((cell) => {
                  const evs = eventsForDay(cell.key);
                  const isToday = cell.key === today;
                  const isSel = cell.key === selectedDay;
                  return (
                    <div
                      key={cell.key}
                      role="button"
                      tabIndex={0}
                      aria-pressed={isSel}
                      aria-label={`${fmtDate(cell.key, { day: 'numeric', month: 'long', year: 'numeric' })}${evs.length ? ` – ${evs.length}` : ''}`}
                      onClick={() => setSelectedDay(cell.key)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedDay(cell.key);
                        }
                      }}
                      className={`min-h-[3.25rem] sm:min-h-[5.5rem] p-1 text-left cursor-pointer transition focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-green-400 ${
                        isSel ? 'bg-green-50' : cell.inMonth ? 'bg-white hover:bg-stone-50' : 'bg-stone-50/70 hover:bg-stone-50'
                      }`}
                    >
                      <div
                        className={`text-[11px] font-black w-6 h-6 rounded-full flex items-center justify-center mb-0.5 ${
                          isToday ? 'bg-green-600 text-white' : cell.inMonth ? (cell.weekday >= 5 ? 'text-stone-400' : 'text-stone-700') : 'text-stone-300'
                        }`}
                      >
                        {cell.day}
                      </div>
                      <div className="space-y-0.5">
                        {evs.slice(0, 3).map((it) => {
                          const isStart = dayKey(it.start_date) === cell.key || cell.weekday === 0;
                          const isEnd = endKey(it) === cell.key || cell.weekday === 6;
                          return (
                            <button
                              key={it.id}
                              type="button"
                              title={titleOf(it)}
                              aria-label={fill(dict.detailAria, { title: titleOf(it) })}
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedDay(cell.key);
                                setDetail(it);
                              }}
                              className={`block w-full h-1.5 sm:h-4 text-[10px] leading-4 font-bold text-white truncate px-1 text-left ${catStyle(it.category).bar} ${isStart ? 'rounded-l-full' : ''} ${isEnd ? 'rounded-r-full' : ''} ${endKey(it) < today ? 'opacity-50' : ''}`}
                            >
                              <span className="hidden sm:inline">{isStart ? titleOf(it) : ' '}</span>
                            </button>
                          );
                        })}
                        {evs.length > 3 ? <div className="text-[9px] sm:text-[10px] font-black text-stone-400 px-0.5">+{evs.length - 3}</div> : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div>
              <h2 className="text-[11px] font-black uppercase tracking-widest text-stone-400 mb-2 px-1">
                {fmtDate(selectedDay, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
              </h2>
              <div className="space-y-2">
                {selectedEvents.length ? selectedEvents.map((it) => renderCard(it, endKey(it) < today)) : emptyBox(dict.noEventsDay)}
              </div>
            </div>
          </div>
        )}

        <div className="mt-14 bg-stone-900 text-white p-8 md:p-10 rounded-[2.5rem] flex flex-col md:flex-row items-center gap-6">
          <div className="shrink-0 w-14 h-14 bg-white/10 rounded-2xl flex items-center justify-center">
            <AlertCircle className="text-green-500" size={28} />
          </div>
          <div>
            <h4 className="text-xl font-bold mb-2">{dict.officialTitle}</h4>
            <p className="text-stone-400 font-medium">{dict.officialDesc}</p>
          </div>
        </div>
      </div>

      {detail && detailStatus ? (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={() => setDetail(null)}>
          <div className="absolute inset-0 bg-stone-900/50 backdrop-blur-sm" />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="schedule-detail-title"
            onClick={(e) => e.stopPropagation()}
            className="relative w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl p-6 max-h-[90vh] overflow-y-auto"
          >
            <button
              type="button"
              autoFocus
              aria-label={dict.close}
              onClick={() => setDetail(null)}
              className="absolute right-4 top-4 w-9 h-9 rounded-full flex items-center justify-center text-stone-400 hover:bg-stone-100 hover:text-stone-700"
            >
              <X size={18} />
            </button>
            <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 mb-2">{dict.detail?.title}</div>
            <h3 id="schedule-detail-title" className="text-2xl font-black text-stone-900 leading-tight pr-10 mb-3">
              {titleOf(detail)}
            </h3>
            <div className="flex flex-wrap items-center gap-2 mb-5">
              <span className="font-black text-stone-900">{fmtRange(detail.start_date, detail.end_date)}</span>
              <span className={`${badge} ${statusClass(detailStatus)}`}>{statusText(detailStatus)}</span>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm mb-5">
              <dt className="text-stone-400 font-bold">{dict.detail?.scope}</dt>
              <dd className="text-stone-800 font-semibold">{scopeLabel(detail.scope)}</dd>
              <dt className="text-stone-400 font-bold">{dict.detail?.studyForm}</dt>
              <dd className="text-stone-800 font-semibold">{dict.studyForms?.[detail.study_form || 'all'] || detail.study_form}</dd>
              <dt className="text-stone-400 font-bold">{dict.detail?.category}</dt>
              <dd>
                <span className={`${badge} ${catStyle(detail.category).badge}`}>{catLabel(detail.category)}</span>
              </dd>
              {detail.location ? (
                <>
                  <dt className="text-stone-400 font-bold">{dict.locationLabel}</dt>
                  <dd className="text-stone-800 font-semibold inline-flex items-start gap-1.5">
                    <MapPin size={14} className="mt-0.5 shrink-0 text-green-600" aria-hidden="true" />
                    {detail.location}
                  </dd>
                </>
              ) : null}
              {detail.academic_year ? (
                <>
                  <dt className="text-stone-400 font-bold">{dict.yearLabel}</dt>
                  <dd className="text-stone-800 font-semibold">{detail.academic_year}</dd>
                </>
              ) : null}
              {detail.source_document ? (
                <>
                  <dt className="text-stone-400 font-bold">{dict.detail?.source}</dt>
                  <dd className="text-stone-700 font-semibold inline-flex items-start gap-1.5 break-all">
                    <FileText size={14} className="mt-0.5 shrink-0 text-stone-400" />
                    {detail.source_document}
                  </dd>
                </>
              ) : null}
            </dl>
            {descOf(detail) ? <p className="text-sm text-stone-600 leading-relaxed whitespace-pre-line mb-5">{descOf(detail)}</p> : null}
            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={() => exportIcs(detail)}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-green-600 text-white text-sm font-black hover:bg-green-700 transition"
              >
                <CalendarPlus size={16} />
                {dict.addToCalendar}
              </button>
              <button
                type="button"
                onClick={() => {
                  goToKey(dayKey(detail.start_date));
                  setView('calendar');
                  setDetail(null);
                }}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full border border-stone-200 text-stone-600 text-sm font-black hover:border-green-400 hover:text-green-700 transition"
              >
                <CalendarDays size={16} />
                {dict.showInCalendar}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
