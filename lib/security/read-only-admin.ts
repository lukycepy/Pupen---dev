import { getServerSupabase } from '@/lib/supabase-server';
import { getReadOnlyStatus, invalidateReadOnlyCache, type ReadOnlyStatus } from '@/lib/security/read-only';

/** Serverová (service role) část Read-Only režimu: přepínání stavu. Neimportovat z proxy/klienta. */

const SITE_CONFIG_ID = Number(process.env.SITE_CONFIG_ID || 1);

export type ReadOnlyAction = 'enable' | 'disable' | 'schedule';
export type ReadOnlySource = 'manual' | 'schedule' | 'automation';

export type ReadOnlyChangeInput = {
  action: ReadOnlyAction;
  reasonCs?: unknown;
  reasonEn?: unknown;
  autoEnableAt?: unknown;
  autoDisableAt?: unknown;
  actor: string;
  source: ReadOnlySource;
};

export class ReadOnlyInputError extends Error {}

function text(v: unknown, max: number) {
  const s = typeof v === 'string' ? v.trim() : '';
  return s ? s.slice(0, max) : null;
}

/**
 * Klient posílá ISO UTC (`new Date(datetime-local).toISOString()`). Čas bez zóny („2026-12-10T10:00“)
 * by Node vyložil v časové zóně serveru, proto ho odmítáme – jinak by se plán posunul o 1–2 h.
 */
function isoOrNull(v: unknown, label: string) {
  const raw = typeof v === 'string' ? v.trim() : '';
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(raw)) {
    throw new ReadOnlyInputError(`${label}: chybí časová zóna (očekáván ISO čas v UTC, např. 2026-12-10T09:00:00.000Z).`);
  }
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) throw new ReadOnlyInputError(`${label}: neplatné datum a čas.`);
  return d.toISOString();
}

/** Tolerance pro „teď“ (vyplněno na minuty, odesláno o pár sekund později, drobný rozdíl hodin). */
const NOW_TOLERANCE_MS = 2 * 60_000;

export function parseReadOnlyAction(v: unknown): ReadOnlyAction | null {
  const s = String(v || '').trim().toLowerCase();
  return s === 'enable' || s === 'disable' || s === 'schedule' ? s : null;
}

export async function applyReadOnlyChange(input: ReadOnlyChangeInput): Promise<{ before: ReadOnlyStatus; after: ReadOnlyStatus }> {
  const configId = Number.isFinite(SITE_CONFIG_ID) && SITE_CONFIG_ID >= 1 ? SITE_CONFIG_ID : 1;
  const before = await getReadOnlyStatus({ fresh: true });
  const nowIso = new Date().toISOString();
  const reason_cs = text(input.reasonCs, 1000);
  const reason_en = text(input.reasonEn, 1000);

  let patch: Record<string, unknown>;
  if (input.action === 'enable') {
    const autoDisable = isoOrNull(input.autoDisableAt, 'Automatické vypnutí');
    if (autoDisable && Date.parse(autoDisable) <= Date.now()) {
      throw new ReadOnlyInputError('Automatické vypnutí musí být v budoucnosti.');
    }
    patch = {
      read_only_mode: true,
      read_only_reason_cs: reason_cs,
      read_only_reason_en: reason_en,
      read_only_enabled_at: nowIso,
      read_only_enabled_by: input.actor,
      read_only_auto_enable_at: null,
      read_only_auto_disable_at: autoDisable,
      read_only_source: input.source,
    };
  } else if (input.action === 'schedule') {
    let autoEnable = isoOrNull(input.autoEnableAt, 'Naplánované zapnutí');
    const autoDisable = isoOrNull(input.autoDisableAt, 'Automatické vypnutí');
    const nowMs = Date.now();
    if (!autoEnable) throw new ReadOnlyInputError('Vyplňte čas naplánovaného zapnutí (od).');
    // Začátek „teď“ nebo o chvíli dříve (okno už běží) je v pořádku – režim se zapne okamžitě.
    // Dřív to server odmítal („auto_enable_at must be in the future“) a plán se neuložil.
    if (Date.parse(autoEnable) < nowMs - NOW_TOLERANCE_MS && !autoDisable) {
      throw new ReadOnlyInputError('Začátek plánu je v minulosti. Zadejte budoucí čas, nebo doplňte i čas vypnutí (do), případně použijte „Zapnout ihned“.');
    }
    if (Date.parse(autoEnable) < nowMs) autoEnable = new Date(nowMs).toISOString();
    if (autoDisable && Date.parse(autoDisable) <= nowMs) throw new ReadOnlyInputError('Čas vypnutí (do) už uplynul.');
    if (autoDisable && Date.parse(autoDisable) <= Date.parse(autoEnable)) {
      throw new ReadOnlyInputError('Čas vypnutí (do) musí být později než čas zapnutí (od).');
    }
    patch = {
      read_only_mode: false,
      read_only_reason_cs: reason_cs,
      read_only_reason_en: reason_en,
      read_only_enabled_at: autoEnable,
      read_only_enabled_by: input.actor,
      read_only_auto_enable_at: autoEnable,
      read_only_auto_disable_at: autoDisable,
      read_only_source: 'schedule',
    };
  } else {
    patch = {
      read_only_mode: false,
      read_only_reason_cs: null,
      read_only_reason_en: null,
      read_only_enabled_at: null,
      read_only_enabled_by: null,
      read_only_auto_enable_at: null,
      read_only_auto_disable_at: null,
      read_only_source: null,
    };
  }

  // Trigger `trg_site_public_config_read_only_mark_logged` (03_wave1_email_and_ro_audit.sql) ve stejném UPDATE
  // nastaví `read_only_last_logged_active` na nový efektivní stav → ruční READ_ONLY_* změna se nezaloguje
  // podruhé jako systémový READ_ONLY_AUTO_* záznam.
  const supabase = getServerSupabase();
  const up = await supabase.from('site_public_config').update({ ...patch, updated_at: nowIso }).eq('id', configId).select('id');
  if (up.error) throw up.error;
  if (!up.data?.length) throw new Error('site_public_config row missing');

  invalidateReadOnlyCache();
  const after = await getReadOnlyStatus({ fresh: true });
  return { before, after };
}
