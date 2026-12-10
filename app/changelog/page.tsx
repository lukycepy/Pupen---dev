import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';

/** Alias `/changelog` → `/{jazyk}/changelog` (podle cookie NEXT_LOCALE, výchozí čeština). */
export default async function ChangelogAlias() {
  const locale = (await cookies()).get('NEXT_LOCALE')?.value === 'en' ? 'en' : 'cs';
  redirect(`/${locale}/changelog`);
}
