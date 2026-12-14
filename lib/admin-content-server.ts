import { z } from 'zod';
import { getServerSupabase } from '@/lib/supabase-server';
import { slugify, SLUG_RE, TRASH_RETENTION_DAYS } from '@/lib/content';

/** Serverové pomocníky pro admin API Modulu 2. Volat jen po requireModulePermission (service role). */

export const MAX_JSON_BYTES = 200_000;

export async function readJson(req: Request): Promise<unknown> {
  if (Number(req.headers.get('content-length') || 0) > MAX_JSON_BYTES) return null;
  const raw = await req.text().catch(() => '');
  if (!raw || raw.length > MAX_JSON_BYTES) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export const uuidSchema = z.string().uuid();
export const slugSchema = z.string().trim().max(120).regex(SLUG_RE);
export const httpsUrlOrNull = z
  .string()
  .trim()
  .max(500)
  .regex(/^https:\/\/[^\s]+$/)
  .nullable();
export const isoDateOrNull = z
  .string()
  .datetime({ offset: true })
  .nullable();

/** Volný slug v tabulce: k obsazenému přidá -2, -3… */
export async function uniqueSlug(table: 'articles' | 'events', wanted: string, excludeId?: string): Promise<string> {
  const base = (slugify(wanted) || 'polozka').slice(0, 100);
  const supabase = getServerSupabase();
  const { data, error } = await supabase.from(table).select('id, slug').like('slug', `${base}%`).limit(200);
  if (error) throw error;
  const taken = new Set((data ?? []).filter((r) => r.id !== excludeId).map((r) => r.slug as string));
  if (!taken.has(base)) return base;
  for (let i = 2; i < 500; i += 1) {
    const candidate = `${base}-${i}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${base}-${Date.now().toString(36)}`;
}

export function trashCutoffIso() {
  return new Date(Date.now() - TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
}

/** Rozdíl dvou objektů pro audit log (jen změněná pole, dlouhé texty zkrácené). */
export function diffFields(before: Record<string, unknown>, after: Record<string, unknown>) {
  const oldValue: Record<string, unknown> = {};
  const newValue: Record<string, unknown> = {};
  const clip = (v: unknown) => (typeof v === 'string' && v.length > 300 ? `${v.slice(0, 300)}…` : v);
  for (const key of Object.keys(after)) {
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
      oldValue[key] = clip(before[key]);
      newValue[key] = clip(after[key]);
    }
  }
  return { oldValue, newValue, changed: Object.keys(newValue).length > 0 };
}
