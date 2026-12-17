import { NextResponse } from 'next/server';
import { sealField } from '@/lib/field-crypto';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireUser, type AuthContext } from '@/lib/auth';
import { uuidSchema } from '@/lib/admin-content-server';
import { FIN_CATEGORIES, toIban } from '@/lib/finance';
import { loadFinConfig, mailFinance, storeDocument } from '@/lib/finance-server';
import type { MemberModule } from '@/lib/members';
import { ModuleHidden, getModuleVisibility, loadMemberProfile, moduleVisibleFor } from '@/lib/members-server';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function assertMember(ctx: AuthContext) {
  const key = 'finance' as MemberModule;
  if (!moduleVisibleFor(ctx.profile, key, await getModuleVisibility(key))) throw new ModuleHidden();
  return (await loadMemberProfile(ctx.user.id)).is_member;
}

/** Moje žádosti o proplacení, zálohy a zůstatek kreditu (FIN-007/028/035). */
export async function GET(req: Request) {
  try {
    const ctx = await requireUser(req);
    const isMember = await assertMember(ctx);
    const db = getServerSupabase();
    const [claims, credits, events] = await Promise.all([
      db.from('fin_reimbursements').select('id, kind, amount, spent_on, status, note, created_at').eq('user_id', ctx.user.id).order('created_at', { ascending: false }).limit(100),
      db.from('fin_credits').select('amount').eq('user_id', ctx.user.id),
      db.from('events').select('id, title:title_cs').order('starts_at', { ascending: false }).limit(30),
    ]);
    for (const r of [claims, credits, events]) if (r.error) throw r.error;
    return NextResponse.json(
      { isMember, items: claims.data, credit: (credits.data ?? []).reduce((s, c) => s + Number(c.amount), 0), events: events.data, travelRate: (await loadFinConfig()).travel_rate },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    if (error instanceof ModuleHidden) return jsonError('not_found', 404);
    return authErrorResponse(error, 'finance/reimbursements');
  }
}

/** Nová žádost s fotkou účtenky, cestovní náhrada (FIN-043) nebo záloha na nákup (FIN-028). */
export async function POST(req: Request) {
  try {
    const ctx = await requireUser(req);
    if (!(await assertMember(ctx))) return jsonError('not_member', 403);
    if (!rateLimit(`finance-claim:${ctx.user.id}`, 10, 60 * 60_000).ok) return jsonError('rate_limited', 429);
    if (Number(req.headers.get('content-length') || 0) > 21_000_000) return jsonError('file_too_large', 413);
    const form = await req.formData().catch(() => null);
    if (!form) return jsonError('invalid_input', 400);
    const get = (k: string) => String(form.get(k) ?? '').trim();
    const kind = get('kind');
    const km = Number(get('km').replace(',', '.'));
    const amount = kind === 'travel' ? Math.round(km * (await loadFinConfig()).travel_rate * 100) / 100 : Number(get('amount').replace(',', '.'));
    const spentOn = get('spent_on');
    const account = get('account_number');
    const category = kind === 'travel' ? 'travel' : get('category');
    const eventId = get('event_id') || null;
    const files = form.getAll('receipts').filter((f): f is File => f instanceof File && f.size > 0).slice(0, 4);
    if (!['receipt', 'travel', 'advance'].includes(kind) || !(amount > 0 && amount <= 1_000_000) || !/^\d{4}-\d{2}-\d{2}$/.test(spentOn) || !(FIN_CATEGORIES as readonly string[]).includes(category) || (eventId && !uuidSchema.safeParse(eventId).success) || (kind === 'receipt' && !files.length)) return jsonError('invalid_input', 400);
    if (!toIban(account)) return jsonError('invalid_account', 400);
    const db = getServerSupabase();
    // FIN-034: stejná částka a datum = upozornění; podruhé ji pošle až s potvrzením.
    if (get('confirm_duplicate') !== '1') {
      const dup = await db.from('fin_reimbursements').select('id').eq('amount', amount).eq('spent_on', spentOn).neq('status', 'rejected').limit(1);
      if (dup.error) throw dup.error;
      if (dup.data.length) return jsonError('duplicate', 409);
    }
    const receipts: string[] = [];
    for (const f of files) {
      try {
        receipts.push(await storeDocument(f, 'claim'));
      } catch {
        return jsonError('invalid_input', 415);
      }
    }
    const { error } = await db.from('fin_reimbursements').insert({ user_id: ctx.user.id, claimant_name: ctx.profile.full_name || ctx.profile.email || ctx.user.id, kind, amount, spent_on: spentOn, category, event_id: eventId, account_number: sealField(account), note: get('note').slice(0, 500), km: kind === 'travel' ? km : null, receipts });
    if (error) throw error;
    await mailFinance((await loadFinConfig()).treasurer_emails, 'payable', { what: 'žádost o proplacení', amount: `${amount} Kč`, due: spentOn });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    if (error instanceof ModuleHidden) return jsonError('not_found', 404);
    return authErrorResponse(error, 'finance/reimbursements');
  }
}
