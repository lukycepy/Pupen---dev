import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabase-server';
import { requireAdmin } from '@/lib/server-auth';
import { getClientIp } from '@/lib/rate-limit';
import { verifyTicketCode } from '@/lib/tickets/signing';
import { loadTicketValidation } from '@/lib/tickets/validation';
import { hashTicketToken, recordScanAttempt } from '@/lib/tickets/scan-log';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Error';
}

export async function GET(req: Request) {
  try {
    const { user } = await requireAdmin(req);
    const url = new URL(req.url);
    const code = verifyTicketCode(url.searchParams.get('token') || '');
    const eventId = url.searchParams.get('eventId') || '';
    const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'cs';
    const supabase = getServerSupabase();

    if (code.signature === 'invalid') {
      await recordScanAttempt(supabase, {
        eventId,
        tokenHash: hashTicketToken(code.token),
        result: 'invalid_signature',
        signature: 'invalid',
        scannedBy: user.email || 'admin',
        source: 'validate_page',
        ip: getClientIp(req),
        userAgent: req.headers.get('user-agent'),
        suspicious: true,
      });
      return NextResponse.json({ ok: false, status: 'invalid', validationStatus: 'invalid', signature: 'invalid', error: 'InvalidSignature' }, { status: 400 });
    }

    const result = await loadTicketValidation(supabase, { token: code.token, eventId, lang });
    if (!result.found) {
      return NextResponse.json({ ok: false, status: 'invalid' }, { status: 404 });
    }

    return NextResponse.json({ ok: true, signature: code.signature, ...result });
  } catch (error: unknown) {
    const message = getErrorMessage(error);
    const status = message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
