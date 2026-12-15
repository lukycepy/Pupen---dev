import { NextResponse } from 'next/server';
import { z } from 'zod';
import { readJson } from '@/lib/admin-content-server';
import { getDictionary } from '@/lib/get-dictionary';
import { fmt } from '@/lib/format';
import { getServerSupabase } from '@/lib/supabase-server';
import { pendingInfoRequest, type TrustboxCategory, type TrustboxStatus, type TrustboxThread } from '@/lib/trustbox';
import { hourNow, loadMessages, notifyHandlers } from '@/lib/trustbox-server';
import { TB_HEADERS, codeSchema, limit, logFailure, reportByCode, tbError, trustboxGate } from '../shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Vlákno podnětu podle přístupového kódu (ADM-004). Kód jde v těle POST, ne v URL (nedostane se do logů).
 * První otevření ověří podnět (kód přišel na e-mail *.czu.cz) a teprve pak ho uvidí řešitelé.
 */
export async function POST(req: Request) {
  const gate = await trustboxGate();
  if (gate) return gate;
  if (!limit(req, 'code', 20, 10 * 60 * 1000)) return tbError('rate_limited', 429);
  const parsed = z.object({ code: codeSchema }).safeParse(await readJson(req));
  if (!parsed.success) return tbError('not_found', 404);
  try {
    const report = await reportByCode(parsed.data.code);
    if (!report) return tbError('not_found', 404);
    let status = report.status as TrustboxStatus;
    if (status === 'unverified') {
      const now = hourNow();
      const { error } = await getServerSupabase().from('trustbox_reports').update({ status: 'new', verified_at: now, last_reporter_at: now }).eq('id', report.id).eq('status', 'unverified');
      if (error) throw error;
      status = 'new';
      const t = (await getDictionary('cs')).trustboxEmails;
      await notifyHandlers(t.newSubject, fmt(t.newText, { label: report.label })).catch((e) => logFailure('notify', e));
    }
    const messages = await loadMessages(report.id);
    const thread: TrustboxThread = {
      label: report.label,
      status,
      category: report.category as TrustboxCategory,
      created_at: report.created_at,
      messages,
      pendingRequest: pendingInfoRequest(messages),
    };
    return NextResponse.json(thread, { headers: TB_HEADERS });
  } catch (error) {
    logFailure('thread', error);
    return tbError('server_error', 500);
  }
}
