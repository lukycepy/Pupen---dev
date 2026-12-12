import { handleGdprExport } from '@/lib/gdpr/export-handler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Zpětná kompatibilita: nový endpoint je `/api/member/gdpr/export?format=json|pdf`. */
export async function GET(req: Request) {
  return handleGdprExport(req, 'json');
}
