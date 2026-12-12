import { readFile } from 'fs/promises';
import { join } from 'path';

/** Logo Pupenu jako data URI pro next/og (čte se jednou a drží v paměti). */
let logoPromise: Promise<string | null> | null = null;
export function getLogoDataUri() {
  if (!logoPromise) {
    logoPromise = readFile(join(process.cwd(), 'public', 'logo.png'))
      .then((buf) => `data:image/png;base64,${buf.toString('base64')}`)
      .catch(() => null);
  }
  return logoPromise;
}

export const OG_SIZE = { width: 1200, height: 630 };

export const OG_COLORS = {
  green: '#16a34a',
  greenDark: '#14532d',
  wheat: '#e8c872',
  wheatSoft: '#fdf6e3',
  ink: '#0c0a09',
  paper: '#fafaf9',
};

export function formatOgDate(value: string | null | undefined, lang: string) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(lang === 'en' ? 'en-GB' : 'cs-CZ', { timeZone: 'Europe/Prague', weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' });
}

/** Společná brandová karta 1200×630: logo, štítek, nadpis, meta řádek, zelený/pšeničný akcent. */
export function BrandOgCard({ logo, eyebrow, title, meta, footer }: { logo: string | null; eyebrow: string; title: string; meta?: string; footer?: string }) {
  const size = title.length > 70 ? 54 : title.length > 40 ? 64 : 76;
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', background: OG_COLORS.paper, position: 'relative', fontFamily: 'sans-serif' }}>
      <div style={{ position: 'absolute', top: 0, left: 0, width: 24, height: '100%', background: OG_COLORS.green, display: 'flex' }} />
      <div style={{ position: 'absolute', right: -120, top: -120, width: 420, height: 420, borderRadius: 9999, background: OG_COLORS.wheatSoft, display: 'flex' }} />
      <div style={{ position: 'absolute', right: 60, bottom: 0, width: 260, height: 14, background: OG_COLORS.wheat, display: 'flex' }} />
      <div style={{ display: 'flex', flexDirection: 'column', padding: '64px 80px 56px 88px', height: '100%' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
          {logo ? <img src={logo} width={74} height={79} alt="" /> : null}
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ fontSize: 30, fontWeight: 800, color: OG_COLORS.ink }}>Pupen</div>
            <div style={{ fontSize: 20, color: '#57534e' }}>Studentský spolek · FAPPZ ČZU</div>
          </div>
        </div>
        <div style={{ display: 'flex', marginTop: 54 }}>
          <div style={{ display: 'flex', fontSize: 22, fontWeight: 800, letterSpacing: 3, textTransform: 'uppercase', color: '#92400e', background: OG_COLORS.wheatSoft, border: `2px solid ${OG_COLORS.wheat}`, borderRadius: 999, padding: '8px 22px' }}>
            {eyebrow}
          </div>
        </div>
        <div style={{ display: 'flex', marginTop: 26, fontSize: size, fontWeight: 900, lineHeight: 1.08, color: OG_COLORS.ink, maxWidth: 1000 }}>{title}</div>
        <div style={{ display: 'flex', flexGrow: 1 }} />
        {meta ? <div style={{ display: 'flex', fontSize: 30, fontWeight: 700, color: OG_COLORS.greenDark }}>{meta}</div> : null}
        <div style={{ display: 'flex', marginTop: 12, fontSize: 22, color: '#78716c' }}>{footer || 'pupen.org'}</div>
      </div>
    </div>
  );
}
