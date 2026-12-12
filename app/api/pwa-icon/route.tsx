import { ImageResponse } from 'next/og';
import { getLogoDataUri } from '@/lib/og/brand';

export const runtime = 'nodejs';

/** Čtvercová ikona PWA (192/512, volitelně maskable s větším okrajem) vygenerovaná z loga. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const size = url.searchParams.get('size') === '512' ? 512 : 192;
  const maskable = url.searchParams.get('maskable') === '1';
  const logo = await getLogoDataUri();
  const inner = Math.round(size * (maskable ? 0.6 : 0.82));
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#ffffff' }}>
        {logo ? <img src={logo} width={Math.round(inner * (564 / 603))} height={inner} alt="" /> : null}
      </div>
    ),
    { width: size, height: size, headers: { 'Cache-Control': 'public, max-age=604800, immutable' } },
  );
}
