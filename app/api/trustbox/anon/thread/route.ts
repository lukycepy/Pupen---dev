import { NextResponse } from 'next/server';
import { guardAnonTrustBox, anonNoStore } from '@/lib/trustbox/anon-guard';
import { getReporterThread, postReporterMessage } from '@/lib/trustbox/anon';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST { secret, action?: 'read' | 'message' | 'info', text?, fields? }
 * Tajný kód se posílá jen v těle požadavku (nikdy v URL), aby neskončil v logu proxy.
 */
export async function POST(req: Request) {
  const g = await guardAnonTrustBox(req, 'thread', 60);
  if (!g.ok) return g.response;
  const b = g.body;
  const secret = String(b.secret || '');
  try {
    if (b.action === 'message' || b.action === 'info') {
      const fields = b.action === 'info' && b.fields && typeof b.fields === 'object' ? (b.fields as Record<string, string>) : undefined;
      const r = await postReporterMessage(secret, fields ? { fields } : { text: String(b.text || '') });
      if (!r.ok) return NextResponse.json({ error: r.code }, { status: r.code === 'NOT_FOUND' ? 404 : 400, headers: anonNoStore });
    }
    const thread = await getReporterThread(secret);
    if (!thread) return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404, headers: anonNoStore });
    return NextResponse.json({ ok: true, ...thread }, { headers: anonNoStore });
  } catch {
    return NextResponse.json({ error: 'ERROR' }, { status: 500, headers: anonNoStore });
  }
}
