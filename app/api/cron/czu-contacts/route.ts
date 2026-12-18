import { NextResponse } from 'next/server';
import { acquireCronLock, cronAuthorized, recordCronRun } from '@/lib/cron';
import { syncCzuContacts } from '@/lib/czu-contacts-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Denní běh: stáhne nejvýš 6 nejstarších stránek adresáře, celý adresář se tak obnoví zhruba za týden. */
export async function POST(req: Request) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (!(await acquireCronLock(req))) return new Response(JSON.stringify({ skipped: 'locked' }), { status: 202, headers: { 'Content-Type': 'application/json' } });
  try {
    const result = await syncCzuContacts();
    await recordCronRun('czu-contacts', result.status !== 'backoff' && result.suspicious === 0, result);
    return NextResponse.json(result);
  } catch (error) {
    console.error('[cron/czu-contacts]', error instanceof Error ? error.message : error);
    await recordCronRun('czu-contacts', false, {});
    return NextResponse.json({ error: 'server_error' }, { status: 500 });
  }
}
