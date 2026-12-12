import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { badRequest, routeError } from '@/lib/http/route-error';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { writeAdminAudit } from '@/lib/admin-audit';
import { getSecuritySettings, updateSecuritySettings } from '@/lib/security/site-settings';
import { normalizeBrandingImage, PDF_BRANDING_BUCKET, PDF_BRANDING_MAX_BYTES, type PdfBrandingKind } from '@/lib/pdf/stamp';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const isKind = (v: unknown): v is PdfBrandingKind => v === 'stamp' || v === 'signature';
const column = (k: PdfBrandingKind) => (k === 'stamp' ? 'pdf_stamp_path' : 'pdf_signature_path');

async function signed(path: string | null) {
  if (!path) return null;
  const r = await getServerSupabase().storage.from(PDF_BRANDING_BUCKET).createSignedUrl(path, 300);
  return r.data?.signedUrl || null;
}

/** GET – stav přepínače a krátkodobé náhledy (signed URL 5 min) z privátního úložiště. */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'pdf_branding', 'view');
    const s = await getSecuritySettings(true);
    return NextResponse.json({ ok: true, attach: s.pdf_attach_stamp, stampUrl: await signed(s.pdf_stamp_path), signatureUrl: await signed(s.pdf_signature_path) });
  } catch (e) {
    return routeError(e);
  }
}

/** POST multipart { kind: stamp|signature, file: PNG/SVG } */
export async function POST(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireModulePermission(req, 'pdf_branding', 'edit');
    const form = await req.formData();
    const kind = form.get('kind');
    const file = form.get('file');
    if (!isKind(kind)) return badRequest('INVALID_KIND');
    if (!(file instanceof File)) return badRequest('NO_FILE');
    if (file.size > PDF_BRANDING_MAX_BYTES) return badRequest('FILE_TOO_LARGE');
    const png = await normalizeBrandingImage(new Uint8Array(await file.arrayBuffer()), file.type).catch((e) => {
      throw new Error(e instanceof Error && /^[A-Z_]+$/.test(e.message) ? e.message : 'INVALID_IMAGE');
    });
    const sb = getServerSupabase();
    const prev = (await getSecuritySettings(true))[column(kind)];
    const path = `${kind}-${Date.now()}.png`;
    const up = await sb.storage.from(PDF_BRANDING_BUCKET).upload(path, png, { contentType: 'image/png', upsert: false });
    if (up.error) throw up.error;
    await updateSecuritySettings({ [column(kind)]: path }, user.email || null);
    if (prev) await sb.storage.from(PDF_BRANDING_BUCKET).remove([prev]).catch(() => null);
    await writeAdminAudit({ adminEmail: user.email, action: 'PDF_BRANDING_UPLOAD', targetId: kind, details: { entity_type: 'pdf_branding' } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return routeError(e);
  }
}

/** PUT { attach: boolean } – přepínač „Přiložit razítko a podpis“. */
export async function PUT(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireModulePermission(req, 'pdf_branding', 'edit');
    const b = (await req.json().catch(() => ({}))) as { attach?: unknown };
    if (typeof b.attach !== 'boolean') return badRequest('INVALID_INPUT');
    const s = await getSecuritySettings(true);
    if (b.attach && !s.pdf_stamp_path && !s.pdf_signature_path) return badRequest('NO_IMAGES');
    await updateSecuritySettings({ pdf_attach_stamp: b.attach }, user.email || null);
    await writeAdminAudit({ adminEmail: user.email, action: 'PDF_BRANDING_TOGGLE', targetId: 'site_settings', details: { entity_type: 'pdf_branding', before: { attach: s.pdf_attach_stamp }, after: { attach: b.attach } } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return routeError(e);
  }
}

/** DELETE ?kind=stamp|signature */
export async function DELETE(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireModulePermission(req, 'pdf_branding', 'edit');
    const kind = new URL(req.url).searchParams.get('kind');
    if (!isKind(kind)) return badRequest('INVALID_KIND');
    const s = await getSecuritySettings(true);
    const prev = s[column(kind)];
    const other = kind === 'stamp' ? s.pdf_signature_path : s.pdf_stamp_path;
    await updateSecuritySettings({ [column(kind)]: null, ...(other ? {} : { pdf_attach_stamp: false }) }, user.email || null);
    if (prev) await getServerSupabase().storage.from(PDF_BRANDING_BUCKET).remove([prev]).catch(() => null);
    await writeAdminAudit({ adminEmail: user.email, action: 'PDF_BRANDING_DELETE', targetId: kind, details: { entity_type: 'pdf_branding' } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return routeError(e);
  }
}
