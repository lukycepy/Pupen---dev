import { NextResponse } from 'next/server';
import { runBankMatching } from '@/lib/bank-transactions/matching';

export const runtime = 'nodejs';

export async function GET(req: Request) {
  const url = new URL(req.url);
  const secret = url.searchParams.get('secret') || '';
  const expected = process.env.CRON_SECRET || '';
  if (!expected || secret !== expected) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const result = await runBankMatching({
    req,
    limit: Number(url.searchParams.get('limit') || 200),
    dryRun: String(url.searchParams.get('dryRun') || '') === 'true',
  });
  if (!result.ok) return NextResponse.json({ error: result.error || 'Error' }, { status: 500 });
  return NextResponse.json(result);
}
