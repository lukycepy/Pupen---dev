import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { getModuleVisibility } from '@/lib/site/modules-server';
import { getLlmConfig } from '@/lib/ai/pi';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET – stav PI: počty zaindexovaných úseků, poslední indexace, konfigurace LLM (bez klíče). */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'pi', 'view');
    const sb = getServerSupabase();
    const types = ['event', 'post', 'faq', 'document', 'page'] as const;
    const counts = await Promise.all(types.map((t) => sb.from('pi_knowledge_chunks').select('id', { count: 'exact', head: true }).eq('source_type', t)));
    const last = await sb.from('pi_knowledge_chunks').select('updated_at').order('updated_at', { ascending: false }).limit(1).maybeSingle();
    const llm = getLlmConfig();
    let llmHost: string | null = null;
    try {
      llmHost = llm.configured ? new URL(llm.baseUrl).host : null;
    } catch {}
    const bySource = Object.fromEntries(types.map((t, i) => [t, counts[i].count || 0]));
    return NextResponse.json(
      {
        ok: true,
        visibility: await getModuleVisibility('ai_assistant'),
        total: Object.values(bySource).reduce((a, b) => a + b, 0),
        bySource,
        lastIndexedAt: (last.data as { updated_at?: string } | null)?.updated_at || null,
        llm: { configured: llm.configured, model: llm.configured ? llm.model : null, host: llmHost, hasApiKey: llm.hasApiKey },
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (e) {
    const m = e instanceof Error ? e.message : 'Error';
    return NextResponse.json({ ok: false, error: m }, { status: m === 'Unauthorized' ? 401 : m === 'Forbidden' ? 403 : 500 });
  }
}
