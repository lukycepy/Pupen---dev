import { createChild } from '@/lib/partners-admin-server';
import { contractSchema } from '../../schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return createChild(req, (await params).id, 'partner_contracts', contractSchema);
}
