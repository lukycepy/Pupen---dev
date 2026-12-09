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

function isoOrNull(v: unknown, field: string) {
  const raw = typeof v === 'string' ? v.trim() : '';
  if (!raw) return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) throw new ReadOnlyInputError(`Invalid ${field}`);
  return d.toISOString();
}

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
    const autoDisable = isoOrNull(input.autoDisableAt, 'auto_disable_at');
    if (autoDisable && Date.parse(autoDisable) <= Date.now()) throw new ReadOnlyInputError('auto_disable_at must be in the future');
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
    const autoEnable = isoOrNull(input.autoEnableAt, 'auto_enable_at');
    const autoDisable = isoOrNull(input.autoDisableAt, 'auto_disable_at');
    if (!autoEnable) throw new ReadOnlyInputError('Missing auto_enable_at');
    if (Date.parse(autoEnable) <= Date.now()) throw new ReadOnlyInputError('auto_enable_at must be in the future');
    if (autoDisable && Date.parse(autoDisable) <= Date.parse(autoEnable)) throw new ReadOnlyInputError('auto_disable_at must be after auto_enable_at');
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

  const supabase = getServerSupabase();
  const up = await supabase.from('site_public_config').update({ ...patch, updated_at: nowIso }).eq('id', configId).select('id');
  if (up.error) throw up.error;
  if (!up.data?.length) throw new Error('site_public_config row missing');

  invalidateReadOnlyCache();
  const after = await getReadOnlyStatus({ fresh: true });
  return { before, after };
}
