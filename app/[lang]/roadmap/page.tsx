import { headers } from 'next/headers';
import { isSandboxEnv } from '@/lib/env/sandbox';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ChevronDown, ListChecks, Route } from 'lucide-react';
import { getDictionary } from '@/lib/get-dictionary';
import PageHeader from '@/app/components/ui/PageHeader';
import { loadPublicRoadmap, type PublicRoadmapItem } from '@/lib/roadmap';

// Roadmapa se čte z DB (roadmap_categories / roadmap_items) a mění se z Pupen Control → Roadmapa.
export const dynamic = 'force-dynamic';

type T = Record<string, string>;

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const en = lang === 'en';
  return {
    title: 'Roadmap · Pupen',
    description: en ? 'What we are working on next – planned and in-progress features of the Pupen website.' : 'Na čem pracujeme – plánované a rozpracované funkce webu Pupen.',
    alternates: { canonical: `/${lang}/roadmap` },
  };
}

const STATUS_CLS: Record<PublicRoadmapItem['status'], string> = {
  planned: 'bg-stone-100 text-stone-700 border-stone-200 dark:bg-stone-800 dark:text-stone-200 dark:border-stone-700',
  in_progress: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950 dark:text-amber-200 dark:border-amber-800',
  testing: 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950 dark:text-sky-200 dark:border-sky-800',
};

function Bar({ value, label, className = '' }: { value: number; label: string; className?: string }) {
  return (
    <div
      className={`h-2 w-full overflow-hidden rounded-full bg-stone-100 dark:bg-stone-800 ${className}`}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
      aria-label={label}
    >
      <div className="h-full rounded-full bg-emerald-600" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

export default async function RoadmapPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: rawLang } = await params;
  const lang = rawLang === 'en' ? 'en' : 'cs';
  const [dict, data] = await Promise.all([getDictionary(lang).catch(() => null), loadPublicRoadmap(lang)]);
  const t = ((dict as Record<string, any> | null)?.roadmapPage || {}) as T;
  const statusLabel = (s: PublicRoadmapItem['status']) => t[`status_${s}`] || s;

  // Veřejný changelog existuje jen v sandboxu.
  const showChangelog = isSandboxEnv((await headers()).get('host'));
  const changelogLink = !showChangelog ? null : (
    <Link
      href={`/${lang}/changelog`}
      className="inline-flex items-center gap-2 rounded-xl px-4 py-3 text-[10px] font-black uppercase tracking-widest border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 transition dark:bg-stone-900 dark:text-stone-200 dark:border-stone-700"
    >
      <ListChecks size={16} aria-hidden />
      {t.changelogLink || 'Changelog'}
    </Link>
  );

  return (
    <div className="min-h-screen bg-stone-50 dark:bg-stone-950 pt-16 pb-24">
      <div className="max-w-4xl mx-auto px-6">
        <PageHeader icon={Route} badge={t.badge || 'Roadmap'} title={t.title || 'Roadmap'} subtitle={t.subtitle || ''} actions={changelogLink} />

        {!data ? (
          <div className="mt-8 rounded-[2rem] border border-stone-100 bg-white p-8 text-center font-bold text-stone-500 dark:bg-stone-900 dark:border-stone-800">{t.unavailable}</div>
        ) : (
          <>
            <section aria-label={t.summary} className="mt-8 rounded-[2rem] border border-stone-100 bg-white p-5 shadow-sm dark:bg-stone-900 dark:border-stone-800">
              <dl className="grid grid-cols-2 gap-4 md:grid-cols-4">
                {[
                  { k: 'planned', v: data.stats.planned, label: t.statPlanned },
                  { k: 'in_progress', v: data.stats.inProgress, label: t.statInProgress },
                  { k: 'testing', v: data.stats.testing, label: t.statTesting },
                ].map((s) => (
                  <div key={s.k} className="rounded-2xl bg-stone-50 p-4 dark:bg-stone-950">
                    <dt className="text-[10px] font-black uppercase tracking-widest text-stone-400">{s.label}</dt>
                    <dd className="mt-1 text-3xl font-black text-stone-900 dark:text-white">{s.v}</dd>
                  </div>
                ))}
                <div className="col-span-2 rounded-2xl bg-emerald-50 p-4 md:col-span-1 dark:bg-emerald-950">
                  <dt className="text-[10px] font-black uppercase tracking-widest text-emerald-700 dark:text-emerald-300">{t.statOverall}</dt>
                  <dd className="mt-1 text-3xl font-black text-emerald-800 dark:text-emerald-200">{data.stats.overallProgress} %</dd>
                  <Bar value={data.stats.overallProgress} label={t.statOverall} className="mt-2 bg-white/70 dark:bg-emerald-900" />
                </div>
              </dl>
              <p className="mt-4 text-sm font-medium text-stone-500">
                {(t.doneHint || '').replace('{n}', String(data.stats.doneCount))}{' '}
                {showChangelog ? (
                  <Link href={`/${lang}/changelog`} className="font-black text-emerald-700 hover:underline dark:text-emerald-400">
                    {t.changelogLink}
                  </Link>
                ) : null}
              </p>
            </section>

            {data.categories.length === 0 ? (
              <div className="mt-8 rounded-[2rem] border border-stone-100 bg-white p-8 text-center font-bold text-stone-500 dark:bg-stone-900 dark:border-stone-800">{t.empty}</div>
            ) : (
              <div className="mt-8 space-y-4">
                {data.categories.map((c, idx) => (
                  <details
                    key={c.id}
                    id={c.slug}
                    open={idx === 0}
                    className="group rounded-[2rem] border border-stone-100 bg-white shadow-sm dark:bg-stone-900 dark:border-stone-800"
                  >
                    <summary className="flex cursor-pointer list-none items-center gap-4 p-5 md:p-6 [&::-webkit-details-marker]:hidden">
                      <div className="min-w-0 flex-1">
                        <h2 className="text-lg font-black tracking-tight text-stone-900 md:text-xl dark:text-white">{c.title}</h2>
                        {c.description ? <p className="mt-0.5 text-sm font-medium text-stone-500">{c.description}</p> : null}
                        <div className="mt-3 flex items-center gap-3">
                          <Bar value={c.progress} label={`${c.title}: ${c.progress} %`} className="max-w-xs" />
                          <span className="whitespace-nowrap text-xs font-black text-stone-500">{c.progress} %</span>
                        </div>
                      </div>
                      <span className="shrink-0 rounded-full bg-stone-100 px-3 py-1 text-xs font-black text-stone-600 dark:bg-stone-800 dark:text-stone-300">
                        {(c.items.length === 1 ? t.countOne : c.items.length < 5 && lang === 'cs' ? t.countFew : t.countMany)?.replace('{n}', String(c.items.length)) || c.items.length}
                      </span>
                      <ChevronDown className="shrink-0 text-stone-400 transition-transform group-open:rotate-180" size={20} aria-hidden />
                    </summary>
                    <ul className="space-y-3 border-t border-stone-100 p-5 md:p-6 dark:border-stone-800">
                      {c.items.map((i) => (
                        <li key={i.id} className="rounded-2xl bg-stone-50 p-4 dark:bg-stone-950">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <h3 className="font-black text-stone-900 dark:text-white">{i.title}</h3>
                            <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-black uppercase tracking-widest ${STATUS_CLS[i.status]}`}>{statusLabel(i.status)}</span>
                          </div>
                          {i.description ? <p className="mt-1 text-sm font-medium leading-relaxed text-stone-600 dark:text-stone-300">{i.description}</p> : null}
                          <div className="mt-3 flex items-center gap-3">
                            <Bar value={i.progress} label={`${i.title}: ${i.progress} %`} />
                            <span className="w-12 text-right text-xs font-black text-stone-500">{i.progress} %</span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </details>
                ))}
              </div>
            )}
            <p className="mt-6 text-center text-xs font-medium text-stone-400">{t.disclaimer}</p>
          </>
        )}
      </div>
    </div>
  );
}
