import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { writeAdminAudit } from '@/lib/admin-audit';
import { badRequest, isUuid, routeError } from '@/lib/http/route-error';
import { computeAbStats, type AbVariant } from '@/lib/newsletter/ab-test';
import { sendNewsletterToRecipients } from '@/lib/newsletter/campaign-send';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const COLS = 'id, subject, html, sent_at, target_count, ab_enabled, subject_a, subject_b, ab_split, ab_mode, ab_sample_pct, ab_winner, ab_decided_at, ab_holdout_count, is_public_archive, archive_published_at';

type Campaign = {
  id: string; subject: string; html: string; sent_at: string | null; target_count: number | null; ab_enabled: boolean | null;
  subject_a: string | null; subject_b: string | null; ab_split: number | null; ab_mode: string | null; ab_sample_pct: number | null;
  ab_winner: AbVariant | null; ab_decided_at: string | null; ab_holdout_count: number | null; is_public_archive: boolean; archive_published_at: string | null;
};

async function load(id: string) {
  const sb = getServerSupabase();
  const c = await sb.from('newsletter').select(COLS).eq('id', id).maybeSingle<Campaign>();
  if (c.error) throw c.error;
  if (!c.data) throw new Error('NOT_FOUND');
  const ev = await sb.from('newsletter_events').select('event_type, email, variant').eq('newsletter_id', id).in('event_type', ['open', 'click']).limit(50_000);
  if (ev.error) throw ev.error;
  const pending = await sb.from('newsletter_ab_holdout').select('email', { count: 'exact', head: true }).eq('newsletter_id', id);
  return { campaign: c.data, stats: c.data.ab_enabled ? computeAbStats(c.data, ev.data || []) : null, pendingHoldout: pending.count ?? 0 };
}

/** GET ?id= – porovnání variant A/B (open/click rate, doporučený vítěz) a stav archivu. */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'newsletter', 'view');
    const id = new URL(req.url).searchParams.get('id');
    if (!isUuid(id)) return badRequest('INVALID_ID');
    const { campaign, stats, pendingHoldout } = await load(id);
    const { html: _html, ...meta } = campaign;
    void _html;
    return NextResponse.json({ ok: true, campaign: meta, stats, pendingHoldout });
  } catch (e) {
    return routeError(e);
  }
}

/** POST { action: 'ab_finalize', id, winner? } | { action: 'archive', id, value } */
export async function POST(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireModulePermission(req, 'newsletter', 'edit');
    const b = (await req.json().catch(() => ({}))) as { action?: unknown; id?: unknown; winner?: unknown; value?: unknown };
    if (!isUuid(b.id)) return badRequest('INVALID_ID');
    const sb = getServerSupabase();

    if (b.action === 'archive') {
      const on = b.value === true;
      const c = await sb.from('newsletter').select('id, sent_at').eq('id', b.id).maybeSingle();
      if (c.error) throw c.error;
      if (!c.data) throw new Error('NOT_FOUND');
      if (on && !c.data.sent_at) return badRequest('NEWSLETTER_NOT_SENT');
      const u = await sb.from('newsletter').update({ is_public_archive: on, archive_published_at: on ? new Date().toISOString() : null }).eq('id', b.id);
      if (u.error) throw u.error;
      await writeAdminAudit({ adminEmail: user.email, action: on ? 'NEWSLETTER_ARCHIVE_PUBLISH' : 'NEWSLETTER_ARCHIVE_HIDE', targetId: b.id });
      return NextResponse.json({ ok: true });
    }

    if (b.action === 'ab_finalize') {
      const { campaign, stats } = await load(b.id);
      if (!campaign.ab_enabled || campaign.ab_mode !== 'sample' || !stats) return badRequest('NEWSLETTER_NOT_AB_SAMPLE');
      if (campaign.ab_winner) return badRequest('NEWSLETTER_AB_ALREADY_DECIDED');
      const winner: AbVariant = b.winner === 'a' || b.winner === 'b' ? b.winner : stats.suggestedWinner;
      const subject = (winner === 'a' ? campaign.subject_a : campaign.subject_b) || campaign.subject;

      // Nejdřív zapíšeme vítěze (podmíněně), aby dvojí kliknutí nerozeslalo zbytek dvakrát.
      const lock = await sb
        .from('newsletter')
        .update({ ab_winner: winner, ab_decided_at: new Date().toISOString() })
        .eq('id', b.id)
        .is('ab_winner', null)
        .select('id')
        .maybeSingle();
      if (lock.error) throw lock.error;
      if (!lock.data) return badRequest('NEWSLETTER_AB_ALREADY_DECIDED');

      const h = await sb.from('newsletter_ab_holdout').select('email').eq('newsletter_id', b.id).limit(100_000);
      if (h.error) throw h.error;
      const emails = (h.data || []).map((r) => String(r.email));
      const res = await sendNewsletterToRecipients({
        supabase: sb,
        campaignId: b.id,
        html: campaign.html,
        // Holdout bez varianty – jeho otevření nezkreslí porovnání vzorků A/B.
        recipients: emails.map((to) => ({ to, subject, variant: '' as const })),
      });
      await sb.from('newsletter_ab_holdout').delete().eq('newsletter_id', b.id);
      await writeAdminAudit({ adminEmail: user.email, action: 'NEWSLETTER_AB_WINNER_SENT', targetId: b.id, details: { winner, recipients: emails.length, ...res } });
      return NextResponse.json({ ok: true, winner, recipients: emails.length, ...res });
    }

    return badRequest('UNKNOWN_ACTION');
  } catch (e) {
    return routeError(e);
  }
}
