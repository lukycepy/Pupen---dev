import { NextResponse } from 'next/server';
import { requireCronRequest } from '@/lib/cron-auth';
import { runImapBankSync } from '@/lib/bank-transactions/imap-sync';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

/** Cron: stáhne bankovní avíza z IMAPu a spustí párování (doporučeno každých 10–15 min). */
export async function GET(req: Request) {
  if (!(await requireCronRequest(req))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const result = await runImapBankSync({ trigger: 'cron', actorEmail: 'cron', req });
  return NextResponse.json(result, { status: result.ok || result.skipped ? 200 : 500 });
}

export const POST = GET;
