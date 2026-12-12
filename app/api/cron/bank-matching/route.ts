import { NextResponse } from 'next/server';
import { requireCronRequest } from '@/lib/cron-auth';
import { runBankMatching } from '@/lib/bank-transactions/matching';

export const runtime = 'nodejs';

export async function GET(req: Request) {
  const url = new URL(req.url);
  if (!(await requireCronRequest(req))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const result = await runBankMatching({
    req,
    limit: Number(url.searchParams.get('limit') || 200),
    dryRun: String(url.searchParams.get('dryRun') || '') === 'true',
  });
  if (!result.ok) {
    console.error('[cron:bank-matching]', result.error);
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
  return NextResponse.json(result);
}
