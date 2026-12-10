import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabase-server';
import { guardPublicGet, guardPublicPostAny } from '@/lib/public-post-guard';
import { isUnsubscribeTokenAccepted, verifyUnsubscribeToken } from '@/lib/newsletter/unsubscribe-token';

/** Neplatný (nebo u přísného režimu chybějící) podpis odkazu → 403. */
function rejectToken(email: string, token: unknown) {
  const status = verifyUnsubscribeToken(email, token);
  if (isUnsubscribeTokenAccepted(status)) return null;
  return NextResponse.json(
    {
      error: status === 'invalid' ? 'Odhlašovací odkaz je neplatný.' : 'Odhlašovací odkaz není podepsaný.',
      code: status === 'invalid' ? 'INVALID_TOKEN' : 'TOKEN_REQUIRED',
    },
    { status: 403 },
  );
}

function toRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function normalizeEmail(input: unknown) {
  return String(input || '').trim().toLowerCase();
}

function normalizeReason(input: unknown) {
  const s = String(input || '').trim();
  return s.slice(0, 80);
}

function normalizeDetail(input: unknown) {
  const s = String(input || '').trim();
  return s.slice(0, 400);
}

function normalizeSmall(input: unknown) {
  const s = String(input || '').trim();
  return s.slice(0, 80);
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Error';
}

function isMissingColumn(error: unknown) {
  const msg = getErrorMessage(error);
  return /(schema cache|does not exist|column)/i.test(msg);
}

async function syncProfileMarketingConsentToFalse(supabase: ReturnType<typeof getServerSupabase>, email: string, nowIso: string) {
  let res = await supabase
    .from('profiles')
    .update({
      marketing_consent: false,
      marketing_consent_at: null,
      updated_at: nowIso,
    })
    .eq('email', email);
  if (res.error && isMissingColumn(res.error)) {
    res = await supabase.from('profiles').update({ marketing_consent: false }).eq('email', email);
  }
  if (res.error && !isMissingColumn(res.error)) throw res.error;
}

export async function GET(req: Request) {
  try {
    const g = await guardPublicGet(req, {
      keyPrefix: 'nl_unsub',
      windowMs: 10 * 60_000,
      max: 30,
      tooManyMessage: 'Příliš mnoho požadavků, zkuste to později.',
    });
    if (!g.ok) return g.response;

    const url = new URL(req.url);
    const email = normalizeEmail(url.searchParams.get('email') || '');
    if (!email) return NextResponse.json({ error: 'Chybí e-mail.' }, { status: 400 });
    const tokenRejected = rejectToken(email, url.searchParams.get('t'));
    if (tokenRejected) return tokenRejected;
    const extras = {
      reason: normalizeReason(url.searchParams.get('reason') || ''),
      detail: normalizeDetail(url.searchParams.get('detail') || ''),
      source: normalizeSmall(url.searchParams.get('source') || ''),
      campaignId: normalizeSmall(url.searchParams.get('n') || ''),
      variant: normalizeSmall(url.searchParams.get('v') || ''),
    };

    const supabase = getServerSupabase();
    const nowIso = new Date().toISOString();
    const payload: Record<string, unknown> = {
      consent: false,
      updated_at: nowIso,
      unsubscribed_at: nowIso,
      unsubscribe_reason: extras.reason || 'one_click',
      unsubscribe_reason_detail: extras.detail || null,
      unsubscribe_source: extras.source || 'email',
      unsubscribe_campaign_id: extras.campaignId || null,
      unsubscribe_variant: extras.variant || null,
    };

    let res = await supabase.from('newsletter_subscriptions').update(payload).eq('email', email);
    if (res.error && isMissingColumn(res.error)) {
      res = await supabase.from('newsletter_subscriptions').update({ consent: false, updated_at: nowIso }).eq('email', email);
    }

    if (res.error) throw res.error;
    await syncProfileMarketingConsentToFalse(supabase, email, nowIso);
    return NextResponse.json({ ok: true, status: 'unsubscribed' });
  } catch (error: unknown) {
    return NextResponse.json({ error: getErrorMessage(error) }, { status: 500 });
  }
}

/**
 * RFC 8058 one-click: tělo `List-Unsubscribe=One-Click` (application/x-www-form-urlencoded nebo multipart/form-data).
 * Takový POST posílá server poštovního klienta (Gmail, Outlook, Apple Mail…) bez Origin hlavičky,
 * proto se u něj nevyžaduje same-site a limit je vyšší (sdílené IP poskytovatelů).
 */
async function isOneClickRequest(req: Request) {
  const ct = String(req.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('application/json')) return false;
  const raw = await req.clone().text().catch(() => '');
  if (!raw) return false;
  if (/(^|&)List-Unsubscribe=One-Click(&|$)/i.test(raw.trim())) return true;
  return /name="?List-Unsubscribe"?\s*\r?\n\r?\n\s*One-Click/i.test(raw);
}

export async function POST(req: Request) {
  try {
    const oneClick = await isOneClickRequest(req);
    const g = await guardPublicPostAny(
      req,
      oneClick
        ? {
            keyPrefix: 'nl_unsub_1click',
            windowMs: 10 * 60_000,
            max: 600,
            sameSite: false,
            honeypotResponse: { ok: true, status: 'unsubscribed' },
            tooManyMessage: 'Příliš mnoho požadavků, zkuste to později.',
          }
        : {
            keyPrefix: 'nl_unsub',
            windowMs: 10 * 60_000,
            max: 30,
            honeypotResponse: { ok: true, status: 'unsubscribed' },
            tooManyMessage: 'Příliš mnoho požadavků, zkuste to později.',
          },
    );
    if (!g.ok) return g.response;
    const body = toRecord(g.body);

    const url = new URL(req.url);
    const email = normalizeEmail(url.searchParams.get('email') || body.email || '');
    const fromQuery = {
      reason: normalizeReason(url.searchParams.get('reason') || ''),
      detail: normalizeDetail(url.searchParams.get('detail') || ''),
      source: normalizeSmall(url.searchParams.get('source') || ''),
      campaignId: normalizeSmall(url.searchParams.get('n') || ''),
      variant: normalizeSmall(url.searchParams.get('v') || ''),
    };
    const extras = {
      reason: normalizeReason(body.reason || fromQuery.reason || (oneClick ? 'one_click' : '')),
      detail: normalizeDetail(body.detail || body.reason_detail || fromQuery.detail),
      source: normalizeSmall(body.source || fromQuery.source || (oneClick ? 'list_unsubscribe' : '')),
      campaignId: normalizeSmall(body.campaignId || body.campaign_id || fromQuery.campaignId),
      variant: normalizeSmall(body.variant || fromQuery.variant),
    };

    if (!email) return NextResponse.json({ error: 'Chybí e-mail.' }, { status: 400 });
    const tokenRejected = rejectToken(email, url.searchParams.get('t') || body.t || body.token);
    if (tokenRejected) return tokenRejected;

    const supabase = getServerSupabase();
    const nowIso = new Date().toISOString();
    const payload: Record<string, unknown> = {
      consent: false,
      updated_at: nowIso,
      unsubscribed_at: nowIso,
      unsubscribe_reason: extras.reason || 'manual',
      unsubscribe_reason_detail: extras.detail || null,
      unsubscribe_source: extras.source || 'web',
      unsubscribe_campaign_id: extras.campaignId || null,
      unsubscribe_variant: extras.variant || null,
    };

    let res = await supabase.from('newsletter_subscriptions').update(payload).eq('email', email);
    if (res.error && isMissingColumn(res.error)) {
      res = await supabase.from('newsletter_subscriptions').update({ consent: false, updated_at: nowIso }).eq('email', email);
    }

    if (res.error) throw res.error;
    await syncProfileMarketingConsentToFalse(supabase, email, nowIso);

    return NextResponse.json({ ok: true, status: 'unsubscribed' });
  } catch (error: unknown) {
    return NextResponse.json({ error: getErrorMessage(error) }, { status: 500 });
  }
}
