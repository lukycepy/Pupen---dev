import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { PASSKEY_PUBLIC_COLUMNS, WebAuthnError } from '@/lib/auth/webauthn';
import { passkeyErrorResponse, passkeyReadOnlyBlock } from '@/lib/auth/passkey-route-utils';
import { recordSecurityEvent } from '@/lib/security/security-events';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Seznam vlastních Passkeys (bez veřejného klíče a counteru). */
export async function GET(req: Request) {
  try {
    const user = await requireUser(req);
    const res = await getServerSupabase()
      .from('user_passkeys')
      .select(PASSKEY_PUBLIC_COLUMNS)
      .eq('user_id', user.id)
      .order('created_at', { ascending: false });
    if (res.error) throw res.error;
    return NextResponse.json({ ok: true, passkeys: res.data || [] }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error: unknown) {
    return passkeyErrorResponse(error);
  }
}

/** Odebrání vlastního Passkey: DELETE /api/auth/passkeys?id=<uuid> */
export async function DELETE(req: Request) {
  try {
    const blocked = await passkeyReadOnlyBlock();
    if (blocked) return blocked;

    const user = await requireUser(req);
    const id = String(new URL(req.url).searchParams.get('id') || '').trim();
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new WebAuthnError('Invalid id', 400);

    const del = await getServerSupabase()
      .from('user_passkeys')
      .delete()
      .eq('id', id)
      .eq('user_id', user.id)
      .select('id, device_name');
    if (del.error) throw del.error;
    const row = (del.data || [])[0] as { id: string; device_name: string | null } | undefined;
    if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const deviceName = row.device_name || 'Passkey';
    await recordSecurityEvent({
      userId: user.id,
      email: user.email || null,
      event: 'PASSKEY_REMOVED',
      req,
      details: { passkey_id: row.id, device_name: deviceName },
      detailCs: `Zařízení: ${deviceName}`,
      detailEn: `Device: ${deviceName}`,
    });

    return NextResponse.json({ ok: true });
  } catch (error: unknown) {
    return passkeyErrorResponse(error);
  }
}
