import { randomInt } from 'node:crypto';
import { NextResponse } from 'next/server';
import { openField } from '@/lib/field-crypto';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { money, toIban, type Account } from '@/lib/finance';
import { FIN_CONFIG_KEY, confirmRegistrationPayment, loadFinConfig, mailFinance, matchTransaction } from '@/lib/finance-server';
import { effectiveAccess } from '@/lib/rbac';
import { getServerSupabase } from '@/lib/supabase-server';
import { actionSchema } from './schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'finance', 'view');
    const year = Math.min(2100, Math.max(2000, Number(new URL(req.url).searchParams.get('year')) || new Date().getFullYear()));
    const db = getServerSupabase();
    const queries = {
      accounts: db.from('fin_accounts').select('*').order('name'),
      balances: db.from('fin_transactions').select('account_id, amount').limit(100000),
      transactions: db.from('fin_transactions').select('*').gte('booked_on', `${year}-01-01`).lte('booked_on', `${year}-12-31`).order('booked_on', { ascending: false }).limit(5000),
      invoices: db.from('fin_invoices').select('*').order('due_on', { ascending: false }).limit(500),
      reimbursements: db.from('fin_reimbursements').select('*').order('created_at', { ascending: false }).limit(500),
      recurring: db.from('fin_recurring').select('*').order('next_due'),
      budgets: db.from('fin_budgets').select('*').eq('year', year),
      grants: db.from('fin_grants').select('*').order('name'),
      grantSpend: db.from('fin_transactions').select('id, storno_of, grant_id, amount, eligible').not('grant_id', 'is', null).limit(20000),
      collections: db.from('fin_collections').select('*'),
      credits: db.from('fin_credits').select('user_id, amount, reason, created_at').order('created_at', { ascending: false }).limit(5000),
      locked: db.from('fin_locked_months').select('month').order('month'),
      eventCash: db.from('fin_event_cash').select('*'),
      events: db.from('events').select('id, title, starts_at').order('starts_at', { ascending: false }).limit(200),
      pending: db.from('event_registrations').select('id, event_id, user_id, full_name, amount_czk, variable_symbol').eq('status', 'pending_payment').limit(500),
      refunds: db.from('event_registrations').select('id, event_id, user_id, full_name, refund_due_czk').gt('refund_due_czk', 0).eq('payment_status', 'paid').limit(500),
      people: db.from('profiles').select('id, full_name').in('role', ['admin', 'superadmin', 'moderator']).eq('is_active', true).limit(200),
      partners: db.from('partner_orgs').select('id, name').order('name').limit(500),
    };
    const keys = Object.keys(queries) as (keyof typeof queries)[];
    const results = await Promise.all(keys.map((k) => queries[k]));
    const data = {} as Record<keyof typeof queries, Record<string, unknown>[]>;
    results.forEach((r, i) => {
      if (r.error) throw r.error;
      data[keys[i]] = (r.data ?? []) as Record<string, unknown>[];
    });
    data.reimbursements = data.reimbursements.map((r) => ({ ...r, account_number: openField(r.account_number as string) }));
    const sums = new Map<string, number>();
    for (const b of data.balances) if (b.account_id) sums.set(b.account_id as string, (sums.get(b.account_id as string) ?? 0) + Number(b.amount));
    const rest: Record<string, unknown> = { ...data };
    delete rest.balances;
    return NextResponse.json(
      {
        ...rest,
        accounts: (data.accounts as unknown as Account[]).map((a) => ({ ...a, opening_balance: Number(a.opening_balance), balance: Number(a.opening_balance) + (sums.get(a.id) ?? 0) })),
        config: await loadFinConfig(),
        year,
        canEdit: effectiveAccess(ctx.profile, 'finance') === 'edit',
        viewerId: ctx.user.id,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return authErrorResponse(error, 'admin/finance');
  }
}

const DB_CODES = ['period_locked', 'archived_record', 'insufficient_credit', 'invalid_status'];

export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'finance', 'edit');
    const parsed = actionSchema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const body = parsed.data;
    const db = getServerSupabase();
    const ok = <T extends { error: { message: string; code?: string } | null }>(r: T): T => {
      if (r.error) throw r.error;
      return r;
    };
    const save = async (table: string, row: Record<string, unknown>, id?: string) =>
      ok(id ? await db.from(table).update(row).eq('id', id) : await db.from(table).insert(row));
    const book = async (row: Record<string, unknown>) => ok(await db.from('fin_transactions').insert({ created_by: ctx.user.id, ...row }).select('id').single()).data!.id as string;
    const today = new Date().toISOString().slice(0, 10);

    try {
      switch (body.action) {
        case 'account':
          await save('fin_accounts', body.row, body.id);
          break;
        case 'tx': {
          const row: Record<string, unknown> = { ...body.row };
          const account = body.row.account_id ? ok(await db.from('fin_accounts').select('kind').eq('id', body.row.account_id).maybeSingle()).data : null;
          if (account?.kind === 'cash') {
            const key = `${body.row.amount > 0 ? 'P' : 'V'}${body.row.booked_on.slice(0, 4)}`;
            const n = ok(await db.rpc('fin_next_doc', { p_key: key })).data as number;
            row.doc_number = `${key}-${String(n).padStart(4, '0')}`;
          }
          const id = await book(row);
          await matchTransaction({ id, amount: body.row.amount, vs: body.row.vs });
          break;
        }
        case 'storno': {
          const tx = ok(await db.from('fin_transactions').select('*').eq('id', body.id).maybeSingle()).data;
          if (!tx || tx.storno_of) return jsonError('invalid_status', 409);
          const rest: Record<string, unknown> = { ...tx };
          for (const key of ['id', 'created_at', 'external_id', 'attachments', 'match_type', 'match_id', 'match_diff', 'created_by']) delete rest[key];
          await book({ ...rest, amount: -Number(tx.amount), booked_on: today, source: 'storno', storno_of: tx.id, description: `STORNO: ${tx.description}`.slice(0, 500) });
          break;
        }
        case 'classify':
          ok(await db.from('fin_transactions').update(body.row).eq('id', body.id));
          break;
        case 'match': {
          const tx = ok(await db.from('fin_transactions').select('amount').eq('id', body.id).maybeSingle()).data;
          if (!tx || Number(tx.amount) <= 0) return jsonError('invalid_status', 409);
          let due = Number(tx.amount);
          if (body.target === 'registration') {
            const reg = ok(await db.from('event_registrations').select('amount_czk').eq('id', body.target_id).maybeSingle()).data;
            if (!reg) return jsonError('not_found', 404);
            due = Number(reg.amount_czk);
            await confirmRegistrationPayment(body.target_id);
          } else {
            const inv = ok(await db.from('fin_invoices').update({ status: 'paid' }).eq('id', body.target_id).select('amount').maybeSingle()).data;
            if (!inv) return jsonError('not_found', 404);
            due = Number(inv.amount);
          }
          ok(await db.from('fin_transactions').update({ match_type: body.target, match_id: body.target_id, match_diff: Number(tx.amount) - due }).eq('id', body.id));
          break;
        }
        case 'overpay': {
          const tx = ok(await db.from('fin_transactions').select('*').eq('id', body.id).maybeSingle()).data;
          const diff = Number(tx?.match_diff ?? 0);
          if (!tx || diff <= 0) return jsonError('invalid_status', 409);
          if (body.to === 'credit') {
            const reg = tx.match_type === 'registration' ? ok(await db.from('event_registrations').select('user_id').eq('id', tx.match_id).maybeSingle()).data : null;
            if (!reg?.user_id) return jsonError('no_account', 409);
            ok(await db.from('fin_credits').insert({ user_id: reg.user_id, amount: diff, reason: 'přeplatek', transaction_id: tx.id }));
          } else {
            await book({ account_id: tx.account_id, booked_on: today, amount: -diff, category: 'other', description: 'Vrácení přeplatku', counterparty: tx.counterparty, counterparty_account: tx.counterparty_account, vs: tx.vs, source: 'refund' });
          }
          ok(await db.from('fin_transactions').update({ match_diff: 0 }).eq('id', body.id));
          break;
        }
        case 'underpaid': {
          const tx = ok(await db.from('fin_transactions').select('match_type, match_id, match_diff, vs').eq('id', body.id).maybeSingle()).data;
          if (!tx || tx.match_type !== 'registration' || Number(tx.match_diff) >= 0) return jsonError('invalid_status', 409);
          const reg = ok(await db.from('event_registrations').select('email').eq('id', tx.match_id).maybeSingle()).data;
          if (!reg || !(await mailFinance([reg.email as string], 'underpaid', { amount: money(-Number(tx.match_diff)), vs: tx.vs }))) return jsonError('mail_failed', 502);
          break;
        }
        case 'refund': {
          const reg = ok(await db.from('event_registrations').select('id, event_id, user_id, full_name, refund_due_czk, payment_status').eq('id', body.registration_id).maybeSingle()).data;
          const amount = Number(reg?.refund_due_czk ?? 0);
          if (!reg || reg.payment_status !== 'paid' || amount <= 0) return jsonError('invalid_status', 409);
          if (body.to === 'credit' && !reg.user_id) return jsonError('no_account', 409);
          // Nejdřív stav registrace (podmíněně), ať se nevrátí dvakrát.
          const done = ok(await db.from('event_registrations').update({ payment_status: 'refunded', status: 'cancelled', refund_due_czk: null }).eq('id', reg.id).eq('payment_status', 'paid').select('id')).data;
          if (!done?.length) return jsonError('invalid_status', 409);
          if (body.to === 'credit') ok(await db.from('fin_credits').insert({ user_id: reg.user_id, amount, reason: body.reason, registration_id: reg.id }));
          else await book({ account_id: body.account_id, booked_on: today, amount: -amount, category: 'tickets', description: `Refundace: ${body.reason}`.slice(0, 500), counterparty: reg.full_name, event_id: reg.event_id, source: 'refund' });
          break;
        }
        case 'credit_apply':
          ok(await db.rpc('fin_apply_credit', { p_registration: body.registration_id }));
          break;
        case 'invoice': {
          if (body.row.party_account && !toIban(body.row.party_account)) return jsonError('invalid_account', 400);
          // FIN-003: vydaná faktura bez VS dostane vlastní, ať jde platbu spárovat.
          const vs = body.row.vs || (body.row.direction === 'issued' && !body.id ? `8${String(randomInt(1e9)).padStart(9, '0')}` : '');
          await save('fin_invoices', { ...body.row, vs }, body.id);
          break;
        }
        case 'invoice_status': {
          const inv = ok(await db.from('fin_invoices').select('*').eq('id', body.id).maybeSingle()).data;
          if (!inv || inv.status !== 'open') return jsonError('invalid_status', 409);
          if (body.status === 'paid') {
            if (!body.account_id) return jsonError('invalid_input', 400);
            await book({ account_id: body.account_id, booked_on: today, amount: (inv.direction === 'issued' ? 1 : -1) * Number(inv.amount), category: inv.direction === 'issued' ? 'sponsorship' : 'other', description: `Faktura ${inv.number}`, counterparty: inv.party_name, vs: inv.vs, event_id: inv.event_id, source: 'invoice', match_type: 'invoice', match_id: inv.id });
          }
          ok(await db.from('fin_invoices').update({ status: body.status }).eq('id', body.id));
          break;
        }
        case 'invoice_send': {
          const inv = ok(await db.from('fin_invoices').select('*').eq('id', body.id).maybeSingle()).data;
          if (!inv || inv.direction !== 'issued' || !inv.party_email) return jsonError('invalid_status', 409);
          const account = ok(await db.from('fin_accounts').select('account_number, iban').eq('kind', 'bank').eq('active', true).order('name').limit(1).maybeSingle()).data;
          const sent = await mailFinance([inv.party_email as string], 'invoice', { number: inv.number, amount: money(Number(inv.amount)), due: inv.due_on, vs: inv.vs, account: (account?.account_number || account?.iban || '') as string });
          if (!sent) return jsonError('mail_failed', 502);
          break;
        }
        case 'reimbursement': {
          const r = ok(await db.from('fin_reimbursements').select('*').eq('id', body.id).maybeSingle()).data;
          if (!r) return jsonError('not_found', 404);
          if (r.user_id === ctx.user.id) return jsonError('own_request', 409);
          let patch: Record<string, unknown>;
          if (body.decision === 'reject' && ['submitted', 'treasurer'].includes(r.status)) patch = { status: 'rejected' };
          else if (body.decision === 'approve' && r.status === 'submitted') patch = { status: 'treasurer', treasurer_by: ctx.user.id };
          else if (body.decision === 'approve' && r.status === 'treasurer') {
            // FIN-008: druhý schvalovatel je předsedkyně (nebo superadmin) a nikdy stejná osoba jako pokladník.
            const { chair_user_id } = await loadFinConfig();
            if (r.treasurer_by === ctx.user.id || (ctx.user.id !== chair_user_id && ctx.profile.role !== 'superadmin')) return jsonError('second_approver', 409);
            patch = { status: 'approved', chair_by: ctx.user.id };
          } else if (body.decision === 'pay' && r.status === 'approved') {
            if (!body.account_id) return jsonError('invalid_input', 400);
            const txId = await book({ account_id: body.account_id, booked_on: today, amount: -Number(r.amount), category: r.category, description: `${r.kind === 'advance' ? 'Záloha' : 'Proplacení'}: ${r.note}`.slice(0, 500), counterparty: r.claimant_name, counterparty_account: r.account_number, event_id: r.event_id, source: 'reimbursement', attachments: r.receipts });
            patch = { status: 'paid', transaction_id: txId };
          } else if (body.decision === 'settle' && r.status === 'paid' && r.kind === 'advance' && body.settled_amount !== undefined && body.account_id) {
            const diff = Number(r.amount) - body.settled_amount;
            if (diff !== 0) await book({ account_id: body.account_id, booked_on: today, amount: diff, category: r.category, description: `Vyúčtování zálohy: ${r.note}`.slice(0, 500), counterparty: r.claimant_name, event_id: r.event_id, source: 'reimbursement' });
            patch = { status: 'settled', settled_amount: body.settled_amount };
          } else return jsonError('invalid_status', 409);
          const updated = ok(await db.from('fin_reimbursements').update(patch).eq('id', body.id).eq('status', r.status).select('id')).data;
          if (!updated?.length) return jsonError('conflict', 409);
          break;
        }
        case 'recurring':
          await save('fin_recurring', body.row, body.id);
          break;
        case 'recurring_book': {
          const r = ok(await db.from('fin_recurring').select('*').eq('id', body.id).maybeSingle()).data;
          if (!r) return jsonError('not_found', 404);
          await book({ account_id: body.account_id, booked_on: today, amount: -Number(r.amount), category: r.category, description: r.name });
          const next = new Date(`${r.next_due}T00:00:00Z`);
          if (r.period === 'monthly') next.setUTCMonth(next.getUTCMonth() + 1);
          else next.setUTCFullYear(next.getUTCFullYear() + 1);
          ok(await db.from('fin_recurring').update({ next_due: next.toISOString().slice(0, 10), reminded_on: null }).eq('id', r.id));
          break;
        }
        case 'budget': {
          let q = db.from('fin_budgets').select('id').eq('year', body.row.year).eq('category', body.row.category);
          q = body.row.event_id ? q.eq('event_id', body.row.event_id) : q.is('event_id', null);
          const existing = ok(await q.maybeSingle()).data;
          await save('fin_budgets', body.row, existing?.id as string | undefined);
          break;
        }
        case 'grant':
          await save('fin_grants', body.row, body.id);
          break;
        case 'collection':
          await save('fin_collections', body.row, body.id);
          break;
        case 'event_cash':
          ok(await db.from('fin_event_cash').upsert(body.row, { onConflict: 'event_id' }));
          break;
        case 'lock':
          // Odemknout uzavřený měsíc smí jen superadmin.
          if (!body.locked && ctx.profile.role !== 'superadmin') return jsonError('superadmin_only', 403);
          ok(body.locked ? await db.from('fin_locked_months').upsert({ month: `${body.month}-01`, locked_by: ctx.user.id }) : await db.from('fin_locked_months').delete().eq('month', `${body.month}-01`));
          break;
        case 'config':
          ok(await db.from('site_settings').upsert({ key: FIN_CONFIG_KEY, value: body.config, is_public: false }, { onConflict: 'key' }));
          break;
      }
    } catch (error) {
      const e = error as { message?: string; code?: string };
      const code = DB_CODES.find((c) => e.message?.includes(c)) ?? (e.code === '23505' ? 'already_exists' : null);
      if (code) return jsonError(code, 409);
      throw error;
    }
    await logAdminAction(ctx, { action: `finance.${body.action}`, targetType: 'finance', targetId: ('id' in body && body.id) || 'finance' });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/finance');
  }
}
