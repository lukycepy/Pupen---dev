import { richTextToSafeHtml } from '@/lib/richtext-server';

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Sanitizuje HTML v `home.testimonials.html_cs/html_en`, které se na homepage
 * vykresluje přes dangerouslySetInnerHTML. Volat při uložení i při čtení
 * (starší záznamy v DB mohou obsahovat nesanitizované HTML).
 */
export function sanitizeHomeConfig<T>(home: T): T {
  if (!isRecord(home)) return home;
  const testimonials = home.testimonials;
  if (!isRecord(testimonials)) return home;

  const next: Record<string, unknown> = { ...testimonials };
  for (const key of ['html_cs', 'html_en'] as const) {
    if (key in next) {
      next[key] = typeof next[key] === 'string' ? richTextToSafeHtml(next[key] as string) : '';
    }
  }
  return { ...home, testimonials: next } as T;
}
