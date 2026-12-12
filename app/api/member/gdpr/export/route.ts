import { handleGdprExport } from '@/lib/gdpr/export-handler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/member/gdpr/export?format=json|pdf – samoobslužný export osobních dat přihlášeného uživatele. */
export async function GET(req: Request) {
  return handleGdprExport(req);
}
