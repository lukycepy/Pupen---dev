import { notFound } from 'next/navigation';
import { getSessionUser } from '@/lib/auth';
import { effectiveAccess } from '@/lib/rbac';

/** Tiskové stránky financí jen pro držitele oprávnění (FIN-039/040); ostatním 404. */
export async function requireFinancePage() {
  const session = await getSessionUser();
  if (!session || effectiveAccess(session.profile, 'finance') === null) notFound();
}
