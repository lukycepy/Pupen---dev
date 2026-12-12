import { NextResponse } from 'next/server';
import { requireCronRequest } from '@/lib/cron-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { runTrustBoxSlaCheck } from '@/lib/trustbox/sla';

interface TrustBoxSettingsRow {
  retention_days?: number | string | null;
  auto_anonymize?: boolean | null;
}

interface TrustBoxIdRow {
  id?: string | null;
}

interface TrustBoxAttachmentRow {
  bucket?: string | null;
  path?: string | null;
  thread_id?: string | null;
}

function chunk<T>(arr: T[], size: number) {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Error';
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  if (!(await requireCronRequest(req))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const supabase = getServerSupabase();

  try {
    // Hlídač 48h SLA: upozornění správců na nevyřízená vlákna (chyba nesmí zastavit retenci).
    await runTrustBoxSlaCheck().catch(() => null);

    const settingsRes = await supabase.from('trust_box_settings').select('retention_days, auto_anonymize').eq('id', 1).maybeSingle();
    if (settingsRes.error) throw settingsRes.error;
    const settings = (settingsRes.data || null) as TrustBoxSettingsRow | null;
    const retentionDays = Number(settings?.retention_days || 365);
    const auto = settings?.auto_anonymize !== false;
    if (!auto) return NextResponse.json({ ok: true, skipped: 'disabled' });

    const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60_000).toISOString();

    const thrRes = await supabase
      .from('trust_box_threads')
      .select('id')
      .is('anonymized_at', null)
      .lt('created_at', cutoff)
      .limit(2000);
    if (thrRes.error) throw thrRes.error;
    const ids = ((thrRes.data || []) as TrustBoxIdRow[]).map((row) => String(row.id || '')).filter(Boolean);
    if (!ids.length) {
      const oldV = await supabase
        .from('trust_box_verifications')
        .delete()
        .lt('expires_at', new Date(Date.now() - 24 * 60 * 60_000).toISOString());
      if (oldV.error) throw oldV.error;
      return NextResponse.json({ ok: true, anonymized: 0, cleanedVerifications: true });
    }

    const attRes = await supabase.from('trust_box_attachments').select('bucket,path,thread_id').in('thread_id', ids);
    if (attRes.error) throw attRes.error;
    const byBucket = new Map<string, string[]>();
    for (const attachment of (attRes.data || []) as TrustBoxAttachmentRow[]) {
      const b = String(attachment.bucket || '');
      const p = String(attachment.path || '');
      if (!b || !p) continue;
      const arr = byBucket.get(b) || [];
      arr.push(p);
      byBucket.set(b, arr);
    }
    for (const [bucket, paths] of byBucket.entries()) {
      for (const part of chunk(paths, 100)) {
        const r = await supabase.storage.from(bucket).remove(part);
        if (r.error) throw r.error;
      }
    }

    const delAtt = await supabase.from('trust_box_attachments').delete().in('thread_id', ids);
    if (delAtt.error) throw delAtt.error;

    const delTokens = await supabase.from('trust_box_access_tokens').delete().in('thread_id', ids);
    if (delTokens.error) throw delTokens.error;

    const delIdent = await supabase.from('trust_box_identities').delete().in('thread_id', ids);
    if (delIdent.error) throw delIdent.error;

    const upd = await supabase
      .from('trust_box_threads')
      .update({ anonymized_at: new Date().toISOString() })
      .in('id', ids);
    if (upd.error) throw upd.error;

    const oldV = await supabase
      .from('trust_box_verifications')
      .delete()
      .lt('expires_at', new Date(Date.now() - 24 * 60 * 60_000).toISOString());
    if (oldV.error) throw oldV.error;

    return NextResponse.json({ ok: true, anonymized: ids.length });
  } catch (error: unknown) {
    console.error('[cron:trustbox-retention]', getErrorMessage(error));
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}
