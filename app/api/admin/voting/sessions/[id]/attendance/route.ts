import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireModulePermission } from '@/lib/auth';
import { uuidSchema } from '@/lib/admin-content-server';
import { countEligibleVoters } from '@/lib/members-server';
import { loadSession, loadSessionAttendance } from '@/lib/voting-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Účast na schůzi (MEM-029): kdo hlasoval aspoň u jednoho bodu. Oprávnění voting/view; jak kdo hlasoval se nikde nevrací. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireModulePermission(req, 'voting', 'view');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    if (!(await loadSession(id))) return jsonError('not_found', 404);
    const [present, eligible] = await Promise.all([loadSessionAttendance(id), countEligibleVoters()]);
    return NextResponse.json({ present, eligible }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/voting/sessions/[id]/attendance');
  }
}
