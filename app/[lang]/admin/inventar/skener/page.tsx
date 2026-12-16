import { notFound } from 'next/navigation';
import Scanner from './Scanner';
import { getSessionUser } from '@/lib/auth';
import { effectiveAccess } from '@/lib/rbac';

export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false } };

export default async function ScannerPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const session = await getSessionUser();
  if (!session || effectiveAccess(session.profile, 'inventory') === null) notFound();
  return <Scanner initial={(await searchParams).token ?? ''} />;
}
