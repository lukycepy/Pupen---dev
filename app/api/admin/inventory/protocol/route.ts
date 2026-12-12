import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { badRequest, isUuid, routeError } from '@/lib/http/route-error';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { writeAdminAudit } from '@/lib/admin-audit';
import { buildLoanProtocol } from '@/lib/pdf/loan-protocol';
import { loadPdfStampImages } from '@/lib/pdf/stamp';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_SIG_BYTES = 400_000;
type Kind = 'handover' | 'return';
const isKind = (v: unknown): v is Kind => v === 'handover' || v === 'return';

/** data:image/png;base64,… → bajty (jen PNG se signaturou formátu). */
function pngFromDataUrl(v: unknown) {
  const m = String(v || '').match(/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return null;
  const buf = Buffer.from(m[1], 'base64');
  if (buf.length < 100 || buf.length > MAX_SIG_BYTES) return null;
  if (buf.readUInt32BE(0) !== 0x89504e47) return null;
  return buf;
}

async function render(loanId: string, kind: Kind) {
  const sb = getServerSupabase();
  const [p, l] = await Promise.all([
    sb.from('inventory_loan_protocols').select('*').eq('loan_id', loanId).eq('kind', kind).maybeSingle(),
    sb.from('inventory_loans').select('*').eq('id', loanId).maybeSingle(),
  ]);
  if (p.error) throw p.error;
  if (l.error) throw l.error;
  if (!p.data || !l.data) return null;
  const it = await sb.from('inventory_items').select('name, inventory_number').eq('id', l.data.item_id).maybeSingle();
  let borrower = String(l.data.borrower_name || '');
  if (!borrower && l.data.borrower_user_id) {
    const pr = await sb.from('profiles').select('first_name, last_name, email').eq('id', l.data.borrower_user_id).maybeSingle();
    borrower = [pr.data?.first_name, pr.data?.last_name].filter(Boolean).join(' ') || String(pr.data?.email || '');
  }
  const stamp = await loadPdfStampImages().catch(() => ({ stamp: null }));
  return buildLoanProtocol({
    kind,
    loanId,
    itemName: it.data?.name || 'Vybavení',
    inventoryNumber: it.data?.inventory_number || null,
    qty: l.data.qty,
    dateFrom: l.data.date_from,
    dateTo: l.data.date_to,
    purpose: l.data.purpose,
    borrower: borrower || '–',
    giverName: p.data.giver_name,
    receiverName: p.data.receiver_name,
    note: p.data.note,
    giverSignaturePng: new Uint8Array(Buffer.from(String(p.data.giver_signature).split(',')[1] || '', 'base64')),
    receiverSignaturePng: new Uint8Array(Buffer.from(String(p.data.receiver_signature).split(',')[1] || '', 'base64')),
    signedAt: new Date(p.data.created_at),
    stampPng: stamp.stamp,
  });
}

function pdfResponse(bytes: Uint8Array, kind: Kind, loanId: string) {
  return new Response(Buffer.from(bytes), {
    headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${kind === 'handover' ? 'predavaci' : 'vratny'}-protokol-${loanId.slice(0, 8)}.pdf"`, 'Cache-Control': 'no-store' },
  });
}

/** GET ?loan_id=&kind= → PDF uloženého protokolu. */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'inventory', 'view');
    const u = new URL(req.url);
    const loanId = u.searchParams.get('loan_id');
    const kind = u.searchParams.get('kind');
    if (!isUuid(loanId) || !isKind(kind)) return badRequest('INVALID_INPUT');
    const bytes = await render(loanId, kind);
    if (!bytes) return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });
    return pdfResponse(bytes, kind, loanId);
  } catch (e) {
    return routeError(e);
  }
}

/** POST { loan_id, kind, giver_name, receiver_name, giver_signature, receiver_signature, note? } → uloží podpisy a vrátí PDF. */
export async function POST(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireModulePermission(req, 'inventory', 'edit');
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    if (!isUuid(b.loan_id) || !isKind(b.kind)) return badRequest('INVALID_INPUT');
    const giverName = String(b.giver_name || '').trim().slice(0, 120);
    const receiverName = String(b.receiver_name || '').trim().slice(0, 120);
    if (!giverName || !receiverName) return badRequest('NAMES_REQUIRED');
    const gs = pngFromDataUrl(b.giver_signature);
    const rs = pngFromDataUrl(b.receiver_signature);
    if (!gs || !rs) return badRequest('SIGNATURES_REQUIRED');
    const sb = getServerSupabase();
    const loan = await sb.from('inventory_loans').select('id').eq('id', b.loan_id).maybeSingle();
    if (!loan.data) return badRequest('NOT_FOUND');
    const up = await sb.from('inventory_loan_protocols').upsert(
      [{
        loan_id: b.loan_id,
        kind: b.kind,
        giver_name: giverName,
        receiver_name: receiverName,
        giver_signature: `data:image/png;base64,${gs.toString('base64')}`,
        receiver_signature: `data:image/png;base64,${rs.toString('base64')}`,
        note: String(b.note || '').trim().slice(0, 1000) || null,
        created_at: new Date().toISOString(),
        created_by: user.email || null,
      }],
      { onConflict: 'loan_id,kind' },
    );
    if (up.error) throw up.error;
    await writeAdminAudit({ adminEmail: user.email, action: `INVENTORY:protocol_${b.kind}`, targetId: String(b.loan_id), details: { entity_type: 'inventory_loan' } });
    const bytes = await render(String(b.loan_id), b.kind);
    if (!bytes) return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });
    return pdfResponse(bytes, b.kind, String(b.loan_id));
  } catch (e) {
    return routeError(e);
  }
}
