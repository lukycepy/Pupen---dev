import { NextResponse } from 'next/server';
import { WebAuthnError } from '@/lib/auth/webauthn';
import { getReadOnlyStatus, readOnlyErrorBody } from '@/lib/security/read-only';

/** Jednotné mapování chyb pro /api/auth/passkeys/**. */
export function passkeyErrorResponse(error: unknown) {
  if (error instanceof WebAuthnError) return NextResponse.json({ error: error.message }, { status: error.status });
  const message = error instanceof Error ? error.message : 'Error';
  const status = message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 500;
  return NextResponse.json({ error: status === 500 ? 'Passkey error' : message }, { status });
}

/**
 * /api/auth/** je z Read-Only blokace v proxy vyjmuté (kvůli přihlášení). Správa Passkeys je ale změna
 * účtu, proto ji při aktivním režimu blokujeme tady.
 */
export async function passkeyReadOnlyBlock() {
  const status = await getReadOnlyStatus();
  if (!status.active) return null;
  return NextResponse.json(readOnlyErrorBody(status), { status: 503, headers: { 'Retry-After': '120' } });
}
