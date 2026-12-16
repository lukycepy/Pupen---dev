import type { SiteModule } from '@/lib/content';
import { getModuleAccess } from '@/lib/public-content';
import { optionalUser } from '@/lib/registrations-server';
import { loadMemberProfile } from '@/lib/members-server';

/** Viditelnost e-shopu (CUST-001) a volitelně přihlášený kupující (nákup jde i bez účtu, SHP-023). */
export async function shopVisitor(req: Request) {
  if ((await getModuleAccess('shop' as SiteModule)) !== 'ok') return null;
  const ctx = await optionalUser(req);
  const isMember = ctx ? (await loadMemberProfile(ctx.user.id)).is_member : false;
  return { ctx, isMember };
}
