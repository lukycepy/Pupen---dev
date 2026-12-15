import { ImageResponse } from 'next/og';

export const OG_SIZE = { width: 1200, height: 630 } as const;
export const OG_CONTENT_TYPE = 'image/png';

/** Sdílený vzhled OG obrázku (WEB-020, AUT-028): černobílý rámeček, zelený akcent, název a štítek. Bez externích fontů a obrázků. */
export function renderOg(input: { badge: string; title: string; footer: string }) {
  const title = input.title.length > 110 ? `${input.title.slice(0, 107)}…` : input.title;
  const size = title.length > 70 ? 54 : title.length > 40 ? 64 : 76;
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', background: '#ffffff', padding: 36 }}>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', border: '6px solid #000000', borderRadius: 48, padding: 56, background: '#ffffff' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <div style={{ display: 'flex', background: '#16a34a', color: '#ffffff', fontSize: 28, fontWeight: 800, padding: '8px 22px', borderRadius: 999, textTransform: 'uppercase', letterSpacing: 3 }}>{input.badge}</div>
          </div>
          <div style={{ display: 'flex', fontSize: size, fontWeight: 800, color: '#000000', lineHeight: 1.1, letterSpacing: -1 }}>{title}</div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 30, color: '#44403c', fontWeight: 700 }}>
            <span style={{ color: '#16a34a', fontWeight: 800, letterSpacing: 6 }}>PUPEN</span>
            <span>{input.footer}</span>
          </div>
        </div>
      </div>
    ),
    { ...OG_SIZE },
  );
}
