import { connect } from 'node:net';
import { appleWalletEnabled } from '@/lib/apple-wallet';
import { STATUS_KEYS, type ServiceState, type StatusKey, type StatusReport } from '@/lib/status';
import { supabase } from '@/lib/supabase';
import { googleWalletEnabled } from '@/lib/wallet';

const TIMEOUT_MS = 4000;
const CACHE_MS = 30_000;
let cache: { at: number; report: StatusReport } | null = null;

async function dbOk(table: string): Promise<boolean> {
  try {
    const { error } = await supabase.from(table).select('*', { head: true, count: 'planned' }).limit(1).abortSignal(AbortSignal.timeout(TIMEOUT_MS));
    return !error;
  } catch {
    return false;
  }
}

async function authOk(): Promise<boolean> {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!base) return false;
  try {
    const res = await fetch(`${base.replace(/\/+$/, '')}/auth/v1/health`, { headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '' }, signal: AbortSignal.timeout(TIMEOUT_MS), cache: 'no-store' });
    return res.ok;
  } catch {
    return false;
  }
}

/** Dosažitelnost poštovního serveru (TCP spojení, bez odeslání zprávy). Host a port lze přepsat `STATUS_MAIL_HOST` / `STATUS_MAIL_PORT`. */
function mailOk(): Promise<boolean> {
  const host = process.env.STATUS_MAIL_HOST || process.env.SMTP_HOST || 'smtp.pupen.org';
  const port = Number(process.env.STATUS_MAIL_PORT) || 465;
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    const done = (ok: boolean) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(TIMEOUT_MS, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

/** Zkontroluje klíčové služby; výsledek se 30 s drží v paměti, aby veřejná stránka nezatěžovala DB a poštu. */
export async function checkServices(): Promise<StatusReport> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.report;
  const [api, database, mail, shop] = await Promise.all([authOk(), dbOk('site_settings'), mailOk(), dbOk('module_settings')]);
  const wallet: ServiceState = googleWalletEnabled() || appleWalletEnabled() ? 'ok' : 'off';
  const states: Record<StatusKey, ServiceState> = {
    web: 'ok',
    api: api ? 'ok' : 'down',
    database: database ? 'ok' : 'down',
    mail: mail ? 'ok' : 'down',
    // E-shop běží nad stejnou DB; nezávislá kontrola by bez objednávek nic neřekla.
    shop: shop ? 'ok' : 'down',
    wallet,
  };
  const services = STATUS_KEYS.map((key) => ({ key, state: states[key] }));
  const report: StatusReport = { overall: services.some((s) => s.state === 'down') ? 'degraded' : 'ok', checked_at: new Date().toISOString(), services };
  cache = { at: Date.now(), report };
  return report;
}
