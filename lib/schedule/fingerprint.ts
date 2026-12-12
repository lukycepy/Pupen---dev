/** Otisk termínu pro detekci duplicit (sdílí parser, náhled v adminu i import na serveru). */

export type FingerprintInput = {
  title: string;
  start_date: string;
  end_date?: string | null;
  scope?: string | null;
  study_form?: string | null;
};

export function normalizeScheduleTitle(title: string): string {
  return String(title || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[‐-―]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[\p{P}\s]+|[\p{P}\s]+$/gu, '');
}

export function buildScheduleFingerprint(it: FingerprintInput): string {
  const start = String(it.start_date || '').slice(0, 10);
  const end = String(it.end_date || '').slice(0, 10);
  // jednodenní termín: end_date prázdné i shodné se start_date je totéž
  return [start, end === start ? '' : end, it.scope || 'CZU', it.study_form || 'all', normalizeScheduleTitle(it.title)].join('|');
}
