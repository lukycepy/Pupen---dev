import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { reindexKnowledgeBase } from '@/lib/ai/indexer';
import { writeAdminAudit } from '@/lib/admin-audit';
import { rateLimit } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

/** POST – znovu zaindexuje znalostní bázi PI z veřejných dat. */
export async function POST(req: Request) {
  try {
    const { user } = await requireModulePermission(req, 'pi', 'edit');
    const rl = await rateLimit({ bucket: 'pi_reindex', key: user.id, windowMs: 60_000, max: 3 });
    if (!rl.ok) return NextResponse.json({ ok: false, error: 'RATE_LIMIT' }, { status: 429 });
    const result = await reindexKnowledgeBase();
    await writeAdminAudit({ adminEmail: user.email, action: 'PI_REINDEX', targetId: 'pi_knowledge_chunks', details: { entity_type: 'pi', ...result } }).catch(() => {});
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    const m = e instanceof Error ? e.message : 'Error';
    if (m !== 'Unauthorized' && m !== 'Forbidden') console.error('[pi-reindex]', m);
    return NextResponse.json({ ok: false, error: m === 'Unauthorized' || m === 'Forbidden' ? m : 'PI_REINDEX_FAILED' }, { status: m === 'Unauthorized' ? 401 : m === 'Forbidden' ? 403 : 500 });
  }
}
