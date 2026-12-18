import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission, requireUser } from '@/lib/auth';
import { rateLimit } from '@/lib/rate-limit';
import { MEMBER_DOCUMENTS_BUCKET } from '@/lib/members';
import { PARTNER_CONTRACTS_BUCKET } from '@/lib/partners';
import { uploadImage, uploadPdf, uploadPrivatePdf } from '@/lib/uploads';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Kam smí který modul nahrávat. Obrázky bez EXIF do public-assets, PDF dokumentů do public-documents. */
const TARGETS = {
  news: { kind: 'image', folder: 'content/news' },
  events: { kind: 'image', folder: 'content/events' },
  about: { kind: 'image', folder: 'content/about' },
  // Fotky do fotosoutěže / možností ankety (VOT-033).
  polls: { kind: 'image', folder: 'content/polls' },
  documents: { kind: 'pdf', folder: '' },
  shop: { kind: 'image', folder: 'content/shop' },
  // Modul 4: interní dokumenty pro členy do privátního bucketu (vrací cestu, ne veřejnou URL).
  members: { kind: 'private_pdf', folder: '' },
  // Partneři & CRM: loga, media kit (veřejné PDF) a smlouvy (privátní bucket).
  partners_logo: { kind: 'image', folder: 'content/partners' },
  partners_kit: { kind: 'pdf', folder: '' },
  partners_contract: { kind: 'private_pdf', folder: '' },
} as const;
type Target = keyof typeof TARGETS;
/** Cíl → klíč modulu pro kontrolu oprávnění. */
const TARGET_MODULE: Partial<Record<Target, string>> = { partners_logo: 'partners', partners_kit: 'partners', partners_contract: 'partners' };
const PRIVATE_BUCKET: Partial<Record<Target, string>> = { partners_contract: PARTNER_CONTRACTS_BUCKET };

/** POST /api/admin/uploads?module=news|events|about|polls|documents|members (multipart, pole `file`). Vrací veřejnou URL, u members cestu `path`. */
export async function POST(req: Request) {
  try {
    const moduleKey = new URL(req.url).searchParams.get('module') as Target | null;
    await requireUser(req);
    if (!moduleKey || !(moduleKey in TARGETS)) return jsonError('invalid_input', 400);
    const ctx = await requireModulePermission(req, TARGET_MODULE[moduleKey] ?? moduleKey, 'edit');
    if (!rateLimit(`content-upload:${ctx.user.id}`, 20, 60_000).ok) return jsonError('rate_limited', 429);

    const target = TARGETS[moduleKey];
    if (target.kind === 'private_pdf') {
      const result = await uploadPrivatePdf(req, PRIVATE_BUCKET[moduleKey] ?? MEMBER_DOCUMENTS_BUCKET);
      if (!result.ok) return jsonError(result.code, result.status);
      await logAdminAction(ctx, { action: 'content.file_uploaded', targetType: moduleKey, newValue: { path: result.path, size: result.size, type: 'application/pdf' } });
      return NextResponse.json({ path: result.path }, { headers: NO_STORE_HEADERS });
    }
    const result = target.kind === 'pdf' ? await uploadPdf(req) : await uploadImage(req, target.folder);
    if (!result.ok) return jsonError(result.code, result.status);

    await logAdminAction(ctx, { action: 'content.file_uploaded', targetType: moduleKey, newValue: { url: result.url, size: result.size, type: result.type } });
    return NextResponse.json({ url: result.url }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/uploads');
  }
}
