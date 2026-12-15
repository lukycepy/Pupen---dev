import { NextResponse } from 'next/server';
import { authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { uuidSchema } from '@/lib/admin-content-server';
import { getDictionary } from '@/lib/get-dictionary';
import { choiceIds, choiceLabel } from '@/lib/voting';
import { buildMinutes } from '@/lib/voting-minutes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Hodnota CSV buňky: uvozovky a ochrana proti CSV/formula injection. */
function cell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

/**
 * Export výsledků hlasování do CSV (VOT-005): jeden řádek na volbu každého uzavřeného bodu, u veřejného
 * hlasování navíc jmenovité hlasy. Tajné hlasy žádnou vazbu na člena nemají. Export se zapisuje do audit logu.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireModulePermission(req, 'voting', 'view');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const minutes = await buildMinutes(id);
    if (!minutes) return jsonError('not_found', 404);
    const dict = await getDictionary('cs');
    const t = dict.voting;
    const fixed = { yes: t.yes, no: t.no, abstain: t.abstain };

    const lines = [['Bod', 'Název', 'Kolo', 'Navrhovatel', 'Typ', 'Tajné', 'Stav', 'Hlasovalo', 'Oprávněných', 'Kvórum', 'Volba', 'Počet hlasů', 'Verdikt', 'Jmenovitě'].map(cell).join(';')];
    for (const [index, q] of minutes.questions.entries()) {
      const common = [index + 1, q.title_cs, q.round_number, q.proposer_name ?? '', dict.taxonomy.questionTypes[q.question_type], q.is_secret ? 'ano' : 'ne', dict.taxonomy.questionStatuses[q.status], q.participants, minutes.eligibleCount, minutes.session.quorum_required];
      if (q.status === 'annulled') {
        // Zrušený bod zůstává v zápisu jako neplatný, bez výsledku.
        lines.push([...common, '', '', `${t.annulledStamp}: ${q.annulled_reason ?? ''}`, ''].map(cell).join(';'));
        continue;
      }
      if (!q.result) {
        lines.push([...common, '', '', '', ''].map(cell).join(';'));
        continue;
      }
      for (const choice of choiceIds(q)) {
        const named = q.named_votes?.filter((v) => v.selected.includes(choice)).map((v) => v.name).join(', ') ?? '';
        lines.push([...common, choiceLabel(choice, q, 'cs', fixed), q.result.tally.counts[choice] ?? 0, t.verdicts[q.result.verdict], named].map(cell).join(';'));
      }
    }

    await logAdminAction(ctx, { action: 'voting_session.exported', targetType: 'voting_session', targetId: id, details: { format: 'csv', questions: minutes.questions.length } });
    const date = new Date().toISOString().slice(0, 10);
    return new NextResponse(`﻿${lines.join('\r\n')}\r\n`, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="hlasovani-${date}-${id.slice(0, 8)}.csv"`,
        'Cache-Control': 'private, no-store, max-age=0',
      },
    });
  } catch (error) {
    return authErrorResponse(error, 'admin/voting/sessions/[id]/export');
  }
}
