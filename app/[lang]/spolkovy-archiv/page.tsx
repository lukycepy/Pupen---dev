import { getServerSupabase } from '@/lib/supabase-server';
import { ARCHIVE_CATEGORIES, ARCHIVE_CATEGORY_LABELS } from '@/lib/ops/inventory';

export const dynamic = 'force-dynamic';

export default async function Page({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<{ year?: string; category?: string }> }) {
  const { lang } = await params;
  const sp = await searchParams;
  const en = lang === 'en';
  const r = await getServerSupabase().from('archive_documents').select('id, title, category, year, file_url, description').eq('visibility', 'public').order('year', { ascending: false }).order('title');
  const all = r.data || [];
  const years = Array.from(new Set(all.map((d) => d.year))).sort((a, b) => b - a);
  const docs = all.filter((d) => (!sp.year || String(d.year) === sp.year) && (!sp.category || d.category === sp.category));
  const cls = 'rounded-xl border border-stone-200 px-3 py-2 text-sm';
  return (
    <main className="mx-auto max-w-3xl px-4 py-16">
      <h1 className="mb-6 text-3xl font-black">{en ? 'Association archive' : 'Archiv spolku'}</h1>
      <form className="mb-6 flex flex-wrap gap-2">
        <select name="year" defaultValue={sp.year || ''} className={cls}><option value="">{en ? 'All years' : 'Všechny roky'}</option>{years.map((y) => <option key={y} value={y}>{y}</option>)}</select>
        <select name="category" defaultValue={sp.category || ''} className={cls}><option value="">{en ? 'All categories' : 'Všechny kategorie'}</option>{ARCHIVE_CATEGORIES.map((c) => <option key={c} value={c}>{en ? ARCHIVE_CATEGORY_LABELS[c].en : ARCHIVE_CATEGORY_LABELS[c].cs}</option>)}</select>
        <button className={`${cls} font-bold`}>{en ? 'Filter' : 'Filtrovat'}</button>
      </form>
      <ul className="space-y-3">
        {docs.map((d) => (
          <li key={d.id} className="rounded-2xl border border-stone-200 p-4">
            <a href={d.file_url} target="_blank" rel="noopener noreferrer" className="font-bold hover:underline">{d.title}</a>
            <div className="text-xs text-stone-500">{d.year} · {en ? ARCHIVE_CATEGORY_LABELS[d.category]?.en : ARCHIVE_CATEGORY_LABELS[d.category]?.cs}{d.description ? ` · ${d.description}` : ''}</div>
          </li>
        ))}
        {!docs.length ? <li className="text-stone-400">{en ? 'No documents.' : 'Žádné dokumenty.'}</li> : null}
      </ul>
    </main>
  );
}
