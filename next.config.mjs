/** @type {import('next').NextConfig} */
import { execSync } from 'node:child_process';
import { withSentryConfig } from '@sentry/nextjs';

/** Verze a čas sestavení pro patičku administrace (git SHA, bez tajných údajů). */
const commit = (() => {
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return 'unknown';
  }
})();

const configuredImageHosts = (process.env.NEXT_IMAGE_REMOTE_HOSTS || '')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean)
  .map((hostname) => ({
    protocol: 'https',
    hostname,
  }));

const nextConfig = {
  env: { NEXT_PUBLIC_BUILD_COMMIT: commit, NEXT_PUBLIC_BUILD_TIME: new Date().toISOString() },
  // postcss (tahá ho sanitize-html) je ve výchozím seznamu externích balíčků Next.js a Turbopack ho
  // pak v SSR načítá přes hashovaný alias `postcss-<hash>`, který za běhu nemusí existovat
  // („Cannot find module“). transpilePackages ho z externích vyřadí a zabalí do server bundlu.
  // Pozor: nepřidávat zároveň do serverExternalPackages (build by spadl na konfliktu).
  transpilePackages: ['postcss'],
  images: {
    formats: ['image/avif', 'image/webp'],
    minimumCacheTTL: 86400,
    qualities: [60, 75],
    remotePatterns: [
      {
        protocol: 'http',
        hostname: 'localhost',
        port: '3000',
      },
      {
        protocol: 'http',
        hostname: '127.0.0.1',
        port: '3000',
      },
      {
        protocol: 'https',
        hostname: 'scontent-prg1-1.xx.fbcdn.net',
      },
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
      },
      {
        protocol: 'https',
        hostname: '**.supabase.co', // For user uploaded images
      },
      {
        protocol: 'https',
        hostname: 'images.ctfassets.net',
      },
      {
        protocol: 'https',
        hostname: '**.public.blob.vercel-storage.com',
      },
      ...configuredImageHosts,
    ],
  },
  async redirects() {
    return [{ source: '/:lang(cs|en)/pro-partnery', destination: '/:lang/partneri#spoluprace', permanent: false }];
  },

  async headers() {
    const csp = [
      "base-uri 'self'",
      "frame-ancestors 'none'",
      "object-src 'none'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' https:",
      "style-src 'self' 'unsafe-inline' https:",
      "img-src 'self' data: blob: https:",
      "font-src 'self' data: https:",
      "connect-src 'self' https: wss:",
      "frame-src 'self' https:",
      "worker-src 'self' blob:",
    ].join('; ');
    const enforceCsp = process.env.CSP_ENFORCE === '1';

    const staticCache = 'public, max-age=86400, stale-while-revalidate=604800';
    return [
      ...['/img/:path*', '/fonts/:path*', '/logo.png', '/wallet-logo.png', '/apple-icon.png', '/favicon.ico'].map((source) => ({ source, headers: [{ key: 'Cache-Control', value: staticCache }] })),
      {
        source: '/downloads/pupen.apk',
        headers: [
          { key: 'Content-Type', value: 'application/vnd.android.package-archive' },
          { key: 'Content-Disposition', value: 'attachment; filename="pupen.apk"' },
          { key: 'Cache-Control', value: 'no-cache' },
        ],
      },
      {
        source: '/sw.js',
        headers: [{ key: 'Cache-Control', value: 'no-store, must-revalidate' }],
      },
      {
        source: '/manifest.json',
        headers: [{ key: 'Cache-Control', value: 'no-store, must-revalidate' }],
      },
      {
        source: '/api/admin/:path*',
        headers: [{ key: 'Cache-Control', value: 'private, no-store, max-age=0' }],
      },
      {
        source: '/api/member/:path*',
        headers: [{ key: 'Cache-Control', value: 'private, no-store, max-age=0' }],
      },
      {
        source: '/api/cron/:path*',
        headers: [{ key: 'Cache-Control', value: 'private, no-store, max-age=0' }],
      },
      {
        source: '/api/auth/:path*',
        headers: [{ key: 'Cache-Control', value: 'private, no-store, max-age=0' }],
      },
      {
        source: '/api/dm/:path*',
        headers: [{ key: 'Cache-Control', value: 'private, no-store, max-age=0' }],
      },
      {
        source: '/api/gdpr/:path*',
        headers: [{ key: 'Cache-Control', value: 'private, no-store, max-age=0' }],
      },
      {
        source: '/api/notifications',
        headers: [{ key: 'Cache-Control', value: 'private, no-store, max-age=0' }],
      },
      {
        source: '/api/health',
        headers: [{ key: 'Cache-Control', value: 'private, no-store, max-age=0' }],
      },
      // Widget akcí smí do rámu jen weby ČZU; ostatní stránky do rámu nepatří.
      {
        source: '/embed/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Content-Security-Policy', value: "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'self' https://czu.cz https://*.czu.cz" },
        ],
      },
      {
        source: '/:path((?!embed/).*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(self)' },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          { key: 'Cross-Origin-Resource-Policy', value: 'same-site' },
          { key: 'Strict-Transport-Security', value: 'max-age=15552000; includeSubDomains' },
          { key: enforceCsp ? 'Content-Security-Policy' : 'Content-Security-Policy-Report-Only', value: csp },
        ],
      },
    ];
  },
};

export default withSentryConfig(nextConfig, {
  silent: true,
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  widenClientFileUpload: true,
  // Odstraní Sentry debug logy z produkčního bundlu (nahrazuje deprecated disableLogger).
  webpack: {
    treeshake: {
      removeDebugLogging: true,
    },
  },
});
