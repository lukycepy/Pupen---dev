import { notFound, redirect } from 'next/navigation';
import type { ContentModule } from '@/lib/content';
import { getModuleAccess } from '@/lib/public-content';

/**
 * Pojistka veřejné stránky modulu (WEB-053, CUST-001): skrytý modul nebo modul jen pro adminy → 404,
 * modul jen pro členy a nepřihlášený návštěvník → přihlášení s návratem zpět.
 */
export async function ensureModuleVisible(module: ContentModule, lang: string, path: string) {
  const access = await getModuleAccess(module);
  if (access === 'login') redirect(`/${lang}/prihlaseni?next=${encodeURIComponent(path)}`);
  if (access !== 'ok') notFound();
}
