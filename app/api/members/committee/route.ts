import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, getUserScopedSupabase, jsonError, requireUser } from '@/lib/auth';
import type { DirectoryEntry } from '@/lib/members';
import { buildVcards } from '@/lib/vcard';
import { ModuleHidden, assertMemberModule } from '@/lib/members-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * vCard (.vcf) výboru (MEM-047): jen členové s funkcí, kteří si v adresáři zapnuli viditelnost, a jen pole,
 * která sami sdílejí (e-mail, telefon). Stejná data jako interní adresář, žádná navíc. Vidí jen aktivní člen.
 */
export async function GET(req: Request) {
  try {
    const ctx = await requireUser(req);
    await assertMemberModule(ctx, 'members');
    // Adresář jde přes RPC member_directory() s JWT uživatele (RLS), takže platí opt-in a sdílená pole.
    const { data, error } = await getUserScopedSupabase(req).rpc('member_directory');
    if (error) throw error;
    const committee = (Array.isArray(data) ? (data as DirectoryEntry[]) : []).filter((m) => m.member_position);
    if (!committee.length) return jsonError('not_found', 404);
    return new NextResponse(buildVcards(committee), {
      headers: { 'Content-Type': 'text/vcard; charset=utf-8', 'Content-Disposition': 'attachment; filename="vybor-pupen.vcf"', ...NO_STORE_HEADERS },
    });
  } catch (error) {
    if (error instanceof ModuleHidden) return jsonError('not_found', 404);
    return authErrorResponse(error, 'members/committee');
  }
}
