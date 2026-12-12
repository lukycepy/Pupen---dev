import Link from 'next/link';
import { ArrowLeft, FileText, Printer, Scale } from 'lucide-react';
import type { LegalDocument, LegalLang } from '@/lib/legal/documents';

const RELATED: Array<{ path: string; cs: string; en: string }> = [
  { path: 'ochrana-soukromi', cs: 'Zásady ochrany osobních údajů', en: 'Privacy Policy' },
  { path: 'tos', cs: 'Podmínky užití portálu', en: 'Terms of Use' },
  { path: 'obchodni-podminky', cs: 'Obchodní podmínky e-shopu', en: 'Shop Terms' },
  { path: 'cookies', cs: 'Cookies', en: 'Cookies' },
];

function SectionBody({ s, print }: { s: LegalDocument['sections'][number]; print?: boolean }) {
  const p = print ? 'text-stone-800 leading-relaxed' : 'text-stone-700 leading-[1.85] font-medium dark:text-stone-300';
  return (
    <div className="space-y-4">
      {s.paragraphs?.map((t, i) => (
        <p key={i} className={p}>{t}</p>
      ))}
      {s.list && (
        <ul className={`list-disc pl-6 space-y-2 ${p}`}>
          {s.list.map((t, i) => <li key={i}>{t}</li>)}
        </ul>
      )}
      {s.table && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr>
                {s.table.head.map((h) => (
                  <th key={h} className="text-left font-black text-stone-900 border-b-2 border-stone-200 py-2 pr-4 dark:text-stone-100 dark:border-stone-700">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {s.table.rows.map((row, i) => (
                <tr key={i} className="align-top">
                  {row.map((c, j) => (
                    <td key={j} className={`border-b border-stone-100 py-2 pr-4 dark:border-stone-800 ${j === 0 ? 'font-bold text-stone-900 dark:text-stone-100' : 'text-stone-700 dark:text-stone-300'}`}>{c}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** Jednotné vykreslení právního dokumentu (web i tisk). */
export default function LegalDocumentView({ doc, lang, print = false, embedded = false }: { doc: LegalDocument; lang: LegalLang; print?: boolean; embedded?: boolean }) {
  const en = lang === 'en';

  if (print) {
    return (
      <div className="min-h-screen bg-white text-stone-900 pb-16">
        <style>{`@media print { .no-print { display: none !important; } body { background: white !important; } }`}</style>
        <div className="no-print max-w-4xl mx-auto px-6 pt-10 flex items-center justify-between gap-4">
          <Link href={`/${lang}/${doc.path}`} className="text-stone-500 hover:text-stone-900 font-bold text-sm">← {en ? 'Back' : 'Zpět'}</Link>
        </div>
        <article className="max-w-4xl mx-auto px-6 pt-8">
          <h1 className="text-3xl font-black mb-3">{doc.title}</h1>
          <p className="text-stone-600 font-medium mb-2">{doc.intro}</p>
          <p className="text-xs text-stone-500 mb-8">{doc.updated}</p>
          {doc.sections.map((s) => (
            <section key={s.id} className="mb-8 break-inside-avoid-page">
              <h2 className="text-xl font-black mb-3">{s.title}</h2>
              <SectionBody s={s} print />
            </section>
          ))}
        </article>
      </div>
    );
  }

  const content = (
    <>
      <nav aria-label={en ? 'Contents' : 'Obsah'} className="bg-white rounded-2xl shadow-sm border border-stone-100 p-4 dark:bg-stone-950 dark:border-stone-800">
        <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 mb-2">{en ? 'Contents' : 'Obsah'}</div>
        <ol className="flex flex-wrap gap-2">
          {doc.sections.map((s) => (
            <li key={s.id}>
              <a href={`#${doc.id}-${s.id}`} className="inline-block px-3 py-1.5 bg-stone-50 hover:bg-stone-100 rounded-xl text-stone-600 hover:text-stone-900 font-bold text-xs transition dark:bg-stone-900 dark:text-stone-300 dark:hover:bg-stone-800">
                {s.title}
              </a>
            </li>
          ))}
        </ol>
      </nav>
      {doc.sections.map((s) => (
        <section key={s.id} id={`${doc.id}-${s.id}`} className="scroll-mt-24 bg-white rounded-[2rem] p-8 md:p-10 shadow-sm border border-stone-100 dark:bg-stone-950 dark:border-stone-800">
          <h2 className="text-2xl font-black text-stone-900 mb-5 dark:text-stone-100">{s.title}</h2>
          <SectionBody s={s} />
        </section>
      ))}
    </>
  );

  if (embedded) {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-2xl font-black text-stone-900 dark:text-stone-100">{doc.title}</h2>
          <p className="text-stone-600 font-medium mt-2 dark:text-stone-400">{doc.intro}</p>
        </div>
        {content}
        <p className="text-xs text-stone-400 font-bold">{doc.updated}</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900 font-sans dark:bg-stone-900">
      <header className="relative overflow-hidden bg-stone-900 text-white pt-24 pb-20 px-6">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-green-900/60 via-stone-900 to-stone-950" />
        <div className="max-w-4xl mx-auto relative z-10">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-10">
            <Link href={`/${lang}`} className="inline-flex items-center gap-2 text-white hover:text-green-400 transition font-bold text-sm">
              <ArrowLeft size={18} /> {en ? 'Back to home' : 'Zpět na úvod'}
            </Link>
            <Link href={`/${lang}/${doc.path}/print`} className="inline-flex items-center gap-2 bg-white/10 text-white px-4 py-2 rounded-xl font-bold text-xs hover:bg-white/20 transition border border-white/10">
              <Printer size={14} /> {en ? 'Print' : 'Tisk'}
            </Link>
          </div>
          <div className="flex items-start gap-5">
            <div className="bg-green-600/20 p-4 rounded-2xl border border-green-500/30 shrink-0">
              <Scale size={32} className="text-green-400" />
            </div>
            <div>
              <div className="inline-flex items-center gap-2 px-3 py-1 bg-green-500/20 text-green-400 rounded-full text-[10px] font-black uppercase tracking-widest border border-green-500/30 mb-4">
                <FileText size={12} /> {doc.badge}
              </div>
              <h1 className="text-4xl md:text-5xl font-black tracking-tight mb-4">{doc.title}</h1>
              <p className="text-lg text-stone-300 font-medium max-w-2xl leading-relaxed">{doc.intro}</p>
            </div>
          </div>
        </div>
      </header>
      <main className="max-w-4xl mx-auto px-6 py-12 space-y-8">
        {content}
        <div className="flex flex-wrap gap-3 pt-6 border-t border-stone-200 dark:border-stone-800">
          {RELATED.filter((r) => r.path !== doc.path).map((r) => (
            <Link key={r.path} href={`/${lang}/${r.path}`} className="text-sm font-bold text-green-700 hover:underline dark:text-green-400">{en ? r.en : r.cs}</Link>
          ))}
        </div>
        <p className="text-center text-stone-400 text-[11px] font-black uppercase tracking-[0.3em]">{doc.updated}</p>
      </main>
    </div>
  );
}
