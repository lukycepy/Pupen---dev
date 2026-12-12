'use client';

import React from 'react';
import { useParams } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { useQuery } from '@tanstack/react-query';
import { Calendar, AlertCircle, Info } from 'lucide-react';
import Skeleton from '../components/Skeleton';

import { getDictionary } from '@/lib/get-dictionary';
import { useSitePageContent } from '@/app/[lang]/components/useSitePageContent';

export default function HarmonogramPage() {
  const params = useParams();
  const lang = (params?.lang as string) || 'cs';
  const page = useSitePageContent('harmonogram', lang);
  const [dict, setDict] = React.useState<any>(null);

  React.useEffect(() => {
    let isMounted = true;
    getDictionary(lang).then(d => {
      if (isMounted) setDict(d.schedule);
    });
    return () => { isMounted = false; };
  }, [lang]);

  const { data: schedule = [], isLoading } = useQuery({
    queryKey: ['public_schedule'],
    queryFn: async () => {
      const { data } = await supabase
        .from('academic_schedule')
        .select('*')
        .eq('is_active', true)
        .order('start_date', { ascending: true });
      return data || [];
    }
  });

  const categories = {
    exam: { color: 'bg-red-100 text-red-700 border-red-200' },
    state_exam: { color: 'bg-rose-100 text-rose-700 border-rose-200' },
    holiday: { color: 'bg-blue-100 text-blue-700 border-blue-200' },
    event: { color: 'bg-green-100 text-green-700 border-green-200' },
    teaching: { color: 'bg-emerald-100 text-emerald-700 border-emerald-200' },
    deadline: { color: 'bg-amber-100 text-amber-700 border-amber-200' },
    admission: { color: 'bg-orange-100 text-orange-700 border-orange-200' },
    graduation: { color: 'bg-violet-100 text-violet-700 border-violet-200' },
    scholarship: { color: 'bg-yellow-100 text-yellow-800 border-yellow-200' },
    consultation: { color: 'bg-cyan-100 text-cyan-700 border-cyan-200' },
    other: { color: 'bg-stone-100 text-stone-700 border-stone-200' }
  };

  const [scopeFilter, setScopeFilter] = React.useState<string>('default');
  const [formFilter, setFormFilter] = React.useState<string>('all');
  const facultyScopes = React.useMemo(() => {
    const set = new Set<string>();
    for (const it of schedule as any[]) {
      const sc = it.scope || 'CZU';
      if (sc !== 'CZU' && sc !== 'FAPPZ') set.add(sc);
    }
    return Array.from(set).sort();
  }, [schedule]);
  const visible = React.useMemo(
    () =>
      (schedule as any[]).filter((it) => {
        const sc = it.scope || 'CZU';
        const okScope =
          scopeFilter === 'all' ? true : scopeFilter === 'default' ? sc === 'CZU' || sc === 'FAPPZ' : sc === scopeFilter;
        const fm = it.study_form || 'all';
        const okForm = formFilter === 'all' || fm === 'all' || fm === formFilter;
        return okScope && okForm;
      }),
    [schedule, scopeFilter, formFilter],
  );
  const locale = lang === 'cs' ? 'cs-CZ' : 'en-GB';
  const fmtRange = (start: string, end?: string | null) => {
    const s = new Date(start);
    if (!end || end === start) return s.toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' });
    const e = new Date(end);
    const sameYear = s.getFullYear() === e.getFullYear();
    const sameMonth = sameYear && s.getMonth() === e.getMonth();
    if (sameMonth && lang === 'cs') return `${s.getDate()}.–${e.toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' })}`;
    return `${s.toLocaleDateString(locale, { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) })} – ${e.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  };
  const scopeBadge = (sc: string) =>
    sc === 'CZU'
      ? 'bg-emerald-600 text-white border-emerald-600'
      : sc === 'FAPPZ'
        ? 'bg-lime-100 text-lime-800 border-lime-300'
        : 'bg-sky-50 text-sky-700 border-sky-200';
  const chip = (active: boolean) =>
    `px-4 py-2 rounded-full text-xs font-black uppercase tracking-wider border transition ${
      active ? 'bg-stone-900 text-white border-stone-900' : 'bg-white text-stone-500 border-stone-200 hover:border-green-400 hover:text-green-700'
    }`;

  if (!dict) return null;

  return (
    <div className="min-h-screen bg-stone-50 pt-24 pb-32">
      <div className="max-w-4xl mx-auto px-6">
        {page.html ? (
          <div className="bg-white border border-stone-100 rounded-[2.5rem] p-8 md:p-10 shadow-sm mb-8">
            {page.title ? <div className="text-2xl md:text-4xl font-black text-stone-900 tracking-tight mb-6">{page.title}</div> : null}
            <div className="prose prose-stone max-w-none" dangerouslySetInnerHTML={{ __html: page.html }} />
          </div>
        ) : null}
        <header className="text-center mb-16">
          <div className="inline-flex p-3 bg-green-100 text-green-600 rounded-2xl mb-6">
            <Calendar size={32} />
          </div>
          <h1 className="text-4xl md:text-6xl font-black text-stone-900 tracking-tighter mb-4">{dict.title}</h1>
          <p className="text-stone-500 text-lg font-medium">{dict.subtitle}</p>
        </header>

        <div className="bg-white border border-stone-100 rounded-[2rem] p-5 shadow-sm mb-8 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-black uppercase tracking-widest text-stone-400 mr-2">{dict.scopeLabel}</span>
            {[
              ['default', dict.scopeFilters?.default],
              ['all', dict.scopeFilters?.all],
              ['CZU', dict.scopeFilters?.czu],
              ['FAPPZ', dict.scopeFilters?.fappz],
            ].map(([k, label]) => (
              <button key={k} type="button" onClick={() => setScopeFilter(k as string)} className={chip(scopeFilter === k)}>
                {label}
              </button>
            ))}
            {facultyScopes.map((sc) => (
              <button key={sc} type="button" onClick={() => setScopeFilter(sc)} className={chip(scopeFilter === sc)}>
                {dict.scopes?.[sc] || sc}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-black uppercase tracking-widest text-stone-400 mr-2">{dict.studyFormLabel}</span>
            {['all', 'full_time', 'combined'].map((k) => (
              <button key={k} type="button" onClick={() => setFormFilter(k)} className={chip(formFilter === k)}>
                {dict.studyForms?.[k] || k}
              </button>
            ))}
          </div>
        </div>

        {isLoading ? (
          <div className="space-y-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="bg-white p-6 md:p-8 rounded-[2.5rem] shadow-xl border border-stone-100 flex flex-col md:flex-row md:items-center gap-6">
                <div className="shrink-0 w-32 space-y-2">
                  <Skeleton className="h-3 w-16 rounded-lg" />
                  <Skeleton className="h-6 w-24 rounded-xl" />
                </div>
                <div className="flex-grow space-y-3">
                  <Skeleton className="h-5 w-28 rounded-full" />
                  <Skeleton className="h-7 w-2/3 rounded-2xl" />
                </div>
                <Skeleton className="h-12 w-12 rounded-2xl" />
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-4">
            {visible.length === 0 ? (
              <div className="bg-white p-20 rounded-[3rem] text-center border border-dashed border-stone-200">
                <p className="text-stone-400 font-bold uppercase tracking-widest">{schedule.length ? dict.filteredEmpty : dict.empty}</p>
              </div>
            ) : (
              visible.map((item: any) => (
                <div key={item.id} className="bg-white p-6 md:p-8 rounded-[2.5rem] shadow-xl border border-stone-100 flex flex-col md:flex-row md:items-center gap-6 group transition hover:shadow-2xl">
                  <div className="shrink-0 md:w-44">
                    <div className="text-[10px] font-black uppercase tracking-widest text-stone-300 mb-1">{dict.dateLabel}</div>
                    <div className="font-black text-stone-900 leading-tight">{fmtRange(item.start_date, item.end_date)}</div>
                  </div>
                  
                  <div className="flex-grow">
                    <div className="flex flex-wrap items-center gap-2 mb-2">
                      <span className={`inline-block px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest border ${scopeBadge(item.scope || 'CZU')}`}>
                        {dict.scopes?.[item.scope || 'CZU'] || item.scope}
                      </span>
                      <span className={`inline-block px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest border ${categories[item.category as keyof typeof categories]?.color || categories.other.color}`}>
                        {dict.categories[item.category] || dict.categories.other}
                      </span>
                      {item.study_form && item.study_form !== 'all' && (
                        <span className="inline-block px-3 py-1 rounded-full text-[10px] font-bold border border-stone-200 text-stone-500">
                          {dict.studyForms?.[item.study_form]}
                        </span>
                      )}
                    </div>
                    <h3 className="text-xl font-bold text-stone-900 group-hover:text-green-600 transition">
                      {lang === 'en' && item.title_en ? item.title_en : item.title}
                    </h3>
                  </div>

                  <div className="shrink-0">
                    <div className="w-12 h-12 bg-stone-50 rounded-2xl flex items-center justify-center text-stone-200 group-hover:bg-green-50 group-hover:text-green-600 transition">
                      <Info size={20} />
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        <div className="mt-16 bg-stone-900 text-white p-10 rounded-[3rem] flex flex-col md:flex-row items-center gap-8">
          <div className="shrink-0 w-16 h-16 bg-white/10 rounded-2xl flex items-center justify-center">
            <AlertCircle className="text-green-500" size={32} />
          </div>
          <div>
            <h4 className="text-xl font-bold mb-2">{dict.officialTitle}</h4>
            <p className="text-stone-400 font-medium">{dict.officialDesc}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
