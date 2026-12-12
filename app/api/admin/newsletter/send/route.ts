import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { sanitizeEmailHtml } from '@/lib/email/sanitize';
import { normalizeAttachment, sendNewsletterToRecipients, type CampaignRecipient, type MailAttachment } from '@/lib/newsletter/campaign-send';
import { assignSplitVariant, clampSamplePct, splitSample } from '@/lib/newsletter/ab-test';

export const runtime = 'nodejs';

interface NewsletterSendBody {
  subject?: unknown;
  html?: unknown;
  categories?: unknown;
  roleIds?: unknown;
  attachments?: unknown;
  ab?: unknown;
  draftId?: unknown;
}

interface NewsletterSubscriptionRow {
  email?: string | null;
  categories?: string[] | null;
  consent?: boolean | null;
}

interface UserRoleRow {
  user_id?: string | null;
}

interface ProfileEmailRow {
  email?: string | null;
}

interface NewsletterInsertRow {
  id?: string | number | null;
}

interface AbInput {
  enabled?: unknown;
  subjectA?: unknown;
  subjectB?: unknown;
  split?: unknown;
  mode?: unknown;
  samplePct?: unknown;
}

function normalizeCategories(input: unknown): string[] {
  const arr = Array.isArray(input) ? input : [];
  const cats = Array.from(new Set(arr.map((x) => String(x || '').trim()).filter(Boolean)));
  if (!cats.length) return ['all'];
  if (cats.includes('all')) return ['all'];
  return cats;
}

function matchesCategories(subCats: unknown, targetCats: string[]) {
  if (targetCats.includes('all')) return true;
  const c = Array.isArray(subCats) ? subCats.map((x) => String(x || '').trim()) : [];
  if (!c.length) return true;
  if (c.includes('all')) return true;
  return c.some((x) => targetCats.includes(x));
}

function normalizeStringArray(input: unknown): string[] {
  return Array.isArray(input) ? input.map((item) => String(item || '').trim()).filter(Boolean) : [];
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Error';
}

export async function POST(req: Request) {
  try {
    const { user, profile } = await requireAdmin(req);
    if (!profile?.is_admin && !profile?.can_manage_admins) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const payload = body as NewsletterSendBody;
    const ab = (payload.ab && typeof payload.ab === 'object' ? payload.ab : {}) as AbInput;
    const subject = String(payload.subject || '').trim().slice(0, 240);
    const html = sanitizeEmailHtml(String(payload.html || '').trim());
    const categories = normalizeCategories(payload.categories);
    const roleIds = normalizeStringArray(payload.roleIds);
    const attachments = Array.isArray(payload.attachments) ? payload.attachments : [];

    const abEnabled = !!ab.enabled;
    const subjectA = String(ab.subjectA || '').trim().slice(0, 240);
    const subjectB = String(ab.subjectB || '').trim().slice(0, 240);
    const abSplitRaw = Number(ab.split);
    const abSplit = Number.isFinite(abSplitRaw) ? Math.min(90, Math.max(10, Math.round(abSplitRaw))) : 50;

    if (!subject || !html) return NextResponse.json({ error: 'Missing fields' }, { status: 400 });
    if (abEnabled && (!subjectA || !subjectB)) return NextResponse.json({ error: 'Missing A/B subjects' }, { status: 400 });

    const draftId = payload.draftId;

    const supabase = getServerSupabase();
    const subs = await supabase.from('newsletter_subscriptions').select('email,categories,consent').order('created_at', { ascending: false });
    if (subs.error) throw subs.error;

    const subscriptions: NewsletterSubscriptionRow[] = Array.isArray(subs.data) ? subs.data : [];
    let recipients = subscriptions
      .filter((subscription) => subscription.consent !== false)
      .filter((subscription) => matchesCategories(subscription.categories, categories))
      .map((subscription) => String(subscription.email || '').trim().toLowerCase())
      .filter(Boolean);

    if (roleIds.length) {
      const rolesRes = await supabase.from('app_user_roles').select('user_id').in('role_id', roleIds);
      if (rolesRes.error) throw rolesRes.error;
      const roleRows: UserRoleRow[] = Array.isArray(rolesRes.data) ? rolesRes.data : [];
      const userIds = Array.from(new Set(roleRows.map((row) => String(row.user_id || '')).filter(Boolean)));
      if (!userIds.length) return NextResponse.json({ ok: true, sent: 0, queued: 0, failed: 0, recipients: 0 });
      const profRes = await supabase.from('profiles').select('email').in('id', userIds);
      if (profRes.error) throw profRes.error;
      const profileRows: ProfileEmailRow[] = Array.isArray(profRes.data) ? profRes.data : [];
      const allowed = new Set(profileRows.map((row) => String(row.email || '').trim().toLowerCase()).filter(Boolean));
      recipients = recipients.filter((e: string) => allowed.has(e));
    }

    if (!recipients.length) return NextResponse.json({ ok: true, sent: 0, queued: 0, failed: 0, recipients: 0 });

    const createdAt = new Date().toISOString();
    const abMode = abEnabled && ab.mode === 'sample' ? 'sample' : 'split';
    const samplePct = clampSamplePct(ab.samplePct);
    const ins = await supabase
      .from('newsletter')
      .insert([
        {
          subject: abEnabled ? subjectA : subject,
          html,
          sent_at: null,
          target_count: recipients.length,
          ab_enabled: abEnabled,
          subject_a: abEnabled ? subjectA : null,
          subject_b: abEnabled ? subjectB : null,
          ab_split: abEnabled ? abSplit : 50,
          ab_mode: abMode,
          ab_sample_pct: abMode === 'sample' ? samplePct : null,
        },
      ])
      .select('id')
      .single<NewsletterInsertRow>();
    if (ins.error) throw ins.error;
    const campaignId = String(ins.data?.id || '');

    let batch: CampaignRecipient[];
    let holdout: string[] = [];
    if (!abEnabled) {
      batch = recipients.map((to) => ({ to, subject, variant: '' }));
    } else if (abMode === 'sample') {
      // Vzorek A + vzorek B hned, zbytek čeká na vyhodnocení (vítězný předmět rozešle admin).
      const parts = splitSample(campaignId, recipients, samplePct);
      holdout = parts.holdout;
      batch = [...parts.a.map((to) => ({ to, subject: subjectA, variant: 'a' as const })), ...parts.b.map((to) => ({ to, subject: subjectB, variant: 'b' as const }))];
      if (holdout.length) {
        for (let i = 0; i < holdout.length; i += 500) {
          const chunk = holdout.slice(i, i + 500).map((email) => ({ newsletter_id: campaignId, email }));
          const h = await supabase.from('newsletter_ab_holdout').insert(chunk);
          if (h.error) throw h.error;
        }
        await supabase.from('newsletter').update({ ab_holdout_count: holdout.length }).eq('id', campaignId);
      }
    } else {
      batch = recipients.map((to) => {
        const variant = assignSplitVariant(campaignId, to, abSplit);
        return { to, subject: variant === 'a' ? subjectA : subjectB, variant };
      });
    }

    const sendRes = await sendNewsletterToRecipients({
      supabase,
      campaignId,
      html,
      recipients: batch,
      attachments: attachments.map((a) => normalizeAttachment(a)).filter((a): a is MailAttachment => a != null),
    });

    await supabase.from('newsletter').update({ sent_at: createdAt }).eq('id', campaignId);

    if (draftId) {
      await supabase.from('newsletter_drafts').update({ status: 'sent', updated_at: createdAt }).eq('id', draftId);
    }

    await supabase
      .from('admin_logs')
      .insert([
        {
          admin_email: user.email || 'admin',
          admin_name: user.user_metadata?.full_name || user.email || 'admin',
          action: 'NEWSLETTER_SENT',
          target_id: campaignId || null,
          details: { categories, roleIds, utmCampaign: campaignId, sent: sendRes.sent, queued: sendRes.queued, failed: sendRes.failed, recipients: recipients.length },
        },
      ])
      .throwOnError();

    return NextResponse.json({ ok: true, campaignId, sent: sendRes.sent, queued: sendRes.queued, failed: sendRes.failed, recipients: recipients.length, holdout: holdout.length });
  } catch (error: unknown) {
    const message = getErrorMessage(error);
    const status = message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
