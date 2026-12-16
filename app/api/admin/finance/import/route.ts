import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { parseStatement } from '@/lib/finance';
import { importRows } from '@/lib/finance-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ account_id: uuidSchema, format: z.enum(['csv', 'gpc', 'mt940']), content: z.string().min(1).max(2_000_000) }).strict();

/** Ruční import bankovního výpisu (FIN-037). */
export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'finance', 'edit');
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const rows = parseStatement(parsed.data.format, parsed.data.content);
    if (!rows.length) return jsonError('empty_statement', 400);
    const result = await importRows(rows, parsed.data.account_id, 'import', ctx.user.id);
    await logAdminAction(ctx, { action: 'finance.import', targetType: 'finance', targetId: parsed.data.account_id, details: result });
    return NextResponse.json(result, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/finance/import');
  }
}
