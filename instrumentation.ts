import * as Sentry from '@sentry/nextjs';

/**
 * Inicializace Sentry pro serverový a edge runtime.
 *
 * Next.js načítá konfiguraci telemetrie výhradně přes `register()` v kořenovém
 * `instrumentation.ts`. Bez tohoto souboru se `sentry.server.config.ts` ani
 * `sentry.edge.config.ts` nikdy nespustí (build na Turbopacku je jinak tiše
 * ignoruje), takže by v produkci nechodily žádné serverové chyby.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    await import('./sentry.server.config');
    if (process.env.LOG_FORMAT === 'json') (await import('./lib/log')).useJsonConsole();
  }
  if (process.env.NEXT_RUNTIME === 'edge') {
    await import('./sentry.edge.config');
  }
}

/**
 * Zachytí chyby ze serverových route handlerů, server actions a RSC renderu
 * a odešle je do Sentry (no-op, pokud není nastaveno DSN).
 */
export const onRequestError: typeof Sentry.captureRequestError = async (...args) => {
  Sentry.captureRequestError(...args);
  if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.NODE_ENV !== 'production') return;
  const [error, request] = args;
  const { recordError } = await import('./lib/error-log');
  console.error(`[request ${request.headers['x-request-id'] ?? '-'}] ${request.method} ${request.path}:`, error instanceof Error ? error.message : error);
  await recordError(error instanceof Error ? error.message : String(error), request.path);
};
