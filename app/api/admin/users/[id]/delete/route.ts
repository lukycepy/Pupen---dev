import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/server-auth';
import { moveToTrash } from '@/lib/trash';

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Error';
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { user, profile } = await requireAdmin(req);
    if (!profile?.is_admin && !profile?.can_manage_admins) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { id: targetUserId } = await ctx.params;
    if (targetUserId === user.id) return NextResponse.json({ error: 'CANNOT_DELETE_SELF' }, { status: 400 });
    // Soft delete: člen jde do koše (přihlášení zablokováno), trvale se smaže po 30 dnech.
    await moveToTrash('profiles', [targetUserId], user.email || null);

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    return NextResponse.json({ error: getErrorMessage(error) }, { status: 500 });
  }
}
