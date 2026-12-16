import { notFound } from 'next/navigation';
import Pos from './Pos';
import { getSessionUser } from '@/lib/auth';
import { effectiveAccess } from '@/lib/rbac';

export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false } };

export default async function PosPage() {
  const session = await getSessionUser();
  if (!session || effectiveAccess(session.profile, 'shop') !== 'edit') notFound();
  return <Pos />;
}
