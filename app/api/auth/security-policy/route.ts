import { NextResponse } from 'next/server';
import { getSecuritySettings } from '@/lib/security/site-settings';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Veřejná (neutajná) politika přihlášení: vyžaduje se 2FA pro admin role? */
export async function GET() {
  const s = await getSecuritySettings();
  return NextResponse.json({ requireAdmin2fa: s.require_admin_2fa }, { headers: { 'Cache-Control': 'no-store' } });
}
