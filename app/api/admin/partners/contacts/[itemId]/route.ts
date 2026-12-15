import { deleteChild, updateChild } from '@/lib/partners-admin-server';
import { contactSchema } from '../../schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ itemId: string }> };

export async function PATCH(req: Request, { params }: Params) {
  return updateChild(req, (await params).itemId, 'partner_contacts', contactSchema);
}

export async function DELETE(req: Request, { params }: Params) {
  return deleteChild(req, (await params).itemId, 'partner_contacts');
}
