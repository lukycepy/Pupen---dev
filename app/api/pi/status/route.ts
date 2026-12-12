import { NextResponse } from 'next/server';
import { getModuleVisibility } from '@/lib/site/modules-server';
import { requireMember } from '@/lib/server-auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET – zda zobrazit Pupen Inteligenci (modul `ai_assistant`: public, nebo members_only pro členy). */
export async function GET(req: Request) {
  const v = await getModuleVisibility('ai_assistant').catch(() => 'hidden' as const);
  const enabled = v === 'public' || (v === 'members_only' && (await requireMember(req).then(() => true, () => false)));
  return NextResponse.json({ ok: true, enabled }, { headers: { 'Cache-Control': 'no-store' } });
}
