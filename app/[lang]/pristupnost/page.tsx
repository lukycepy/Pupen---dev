import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Pupen – Přístupnost / Accessibility' };

export default async function PristupnostPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: raw } = await params;
  const en = raw === 'en';
  const tx = (cs: string, e: string) => (en ? e : cs);
  const items = en
    ? ['Skip-to-content link at the top of every page.', 'Full keyboard navigation with visible focus.', 'Text alternatives for informative images.', 'Light and dark mode; respects the system reduced-motion setting.', 'Accessibility panel (button in the bottom corner of every page): larger text (112 % / 125 %), high-contrast mode, reduced motion and a dyslexia-friendly font; settings are kept in your browser.', 'Czech and English versions.']
    : ['Odkaz „Přeskočit na obsah“ na začátku každé stránky.', 'Plné ovládání klávesnicí s viditelným zvýrazněním fokusu.', 'Textové alternativy k informativním obrázkům.', 'Světlý a tmavý režim; respektujeme systémové omezení animací.', 'Přístupnostní panel (tlačítko v dolním rohu každé stránky): větší písmo (112 % / 125 %), režim vysokého kontrastu, omezení animací a písmo pro dyslektiky; nastavení se pamatuje v prohlížeči.', 'Česká a anglická verze.'];
  return (
    <div className="bg-white text-black dark:bg-black dark:text-white px-5 py-12">
      <article className="mx-auto max-w-2xl space-y-6">
        <h1 className="text-4xl font-black tracking-tighter">{tx('Prohlášení o přístupnosti', 'Accessibility statement')}</h1>
        <p className="font-medium">
          {tx('Spolek Pupen se snaží, aby byl web pupen.org použitelný pro co nejvíce lidí. Vycházíme z doporučení WCAG 2.1 úrovně AA. Web není plně auditován, na zlepšování průběžně pracujeme.',
            'Pupen strives to make pupen.org usable for as many people as possible. We follow WCAG 2.1 level AA guidelines. The site has not been fully audited and we keep improving it.')}
        </p>
        <h2 className="text-xl font-black">{tx('Co již podporujeme', 'What we support')}</h2>
        <ul className="list-disc pl-6 space-y-1 font-medium">{items.map((i) => <li key={i}>{i}</li>)}</ul>
        <h2 className="text-xl font-black">{tx('Narazili jste na problém?', 'Found a problem?')}</h2>
        <p className="font-medium">
          {tx('Napište nám na ', 'Write to us at ')}<a className="underline" href="mailto:info@pupen.org">info@pupen.org</a>
          {tx(' a my se vám ozveme s řešením či alternativním způsobem přístupu k obsahu.', ' and we will respond with a fix or an alternative way to access the content.')}
        </p>
      </article>
    </div>
  );
}
