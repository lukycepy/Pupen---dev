import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { mailcowConfigured } from '@/lib/mailcow';
import { sendMail } from '@/lib/mailer';
import { blockLinks, type Block } from '@/lib/newsletter';
import { deliver, enqueueCampaign, subscribe } from '@/lib/newsletter-server';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { getDictionary } from '@/lib/get-dictionary';
import { getServerSupabase } from '@/lib/supabase-server';
import { ENTITIES, actionSchema } from './schema';
import { displayName } from '@/lib/real-name';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'newsletter', 'view');
    const db = getServerSupabase();
    const get = (table: string, order: string, asc = false, limit = 500) => db.from(table).select('*').order(order, { ascending: asc }).limit(limit);
    const results = await Promise.all([
      get('nl_campaigns', 'created_at'),
      db.from('nl_subscribers').select('id, email, name, segments, status, source, created_at').order('created_at', { ascending: false }).limit(2000),
      db.from('nl_sends').select('campaign_id, variant, status, opened_at, clicked_at, unsubscribed_at, email, sent_at').order('sent_at', { ascending: false, nullsFirst: false }).limit(10000),
      get('pr_posts', 'created_at'),
      get('pr_snippets', 'title', true),
      get('pr_places', 'remove_on', true),
      get('pr_contacts', 'name', true),
      get('pr_press', 'published_on'),
      get('pr_media', 'title', true),
      get('pr_days', 'month', true),
      get('member_notices', 'created_at', false, 100),
      get('mail_inbox', 'received_at', false, 200),
      db.from('pr_team_members').select('team, user_id'),
      db.from('profiles').select('id, full_name, username, role').eq('is_active', true).order('full_name').limit(1000),
      db.from('events').select('id, slug, title_cs, starts_at').order('starts_at', { ascending: false }).limit(60),
    ]);
    for (const r of results) if (r.error) throw r.error;
    const [campaigns, subscribers, sends, posts, snippets, places, contacts, press, media, days, notices, inbox, teams, people, events] = results.map((r) => r.data ?? []);
    const registrations = await db.from('event_registrations').select('event_id').eq('status', 'confirmed').in('event_id', events.map((e) => (e as { id: string }).id)).limit(10000);
    return NextResponse.json(
      {
        campaigns, subscribers, sends, posts, snippets, places, contacts, press, media, days, notices, inbox, teams, events,
        people: (people as { id: string; full_name: string | null; username: string | null; role: string }[]).map((p) => ({ id: p.id, name: displayName(p), staff: p.role !== 'member' })),
        registrations: (registrations.data ?? []).map((r) => r.event_id),
        mailcow: mailcowConfigured(),
        inboxConfigured: !!process.env.INBOX_IMAP_HOST,
        webmail: process.env.MAIL_WEBMAIL_URL ?? '',
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return authErrorResponse(error, 'admin/pr');
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'newsletter', 'edit');
    const parsed = actionSchema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const body = parsed.data;
    const db = getServerSupabase();
    const ok = <T extends { error: { message: string } | null }>(r: T): T => {
      if (r.error) throw r.error;
      return r;
    };
    const campaignOf = async (id: string) => ok(await db.from('nl_campaigns').select('*').eq('id', id).maybeSingle()).data as null | { id: string; kind: string; subject: string; blocks: Block[]; status: string };
    let result: Record<string, unknown> = { ok: true };

    switch (body.action) {
      case 'save': {
        const spec = ENTITIES[body.entity];
        const row = spec.row.safeParse(body.row);
        if (!row.success) return jsonError('invalid_input', 400);
        const data: Record<string, unknown> = { ...row.data };
        if (body.entity === 'subscriber') {
          if (!body.id) return jsonError('invalid_input', 400);
        }
        if (body.entity === 'campaign' && body.id && !['draft', 'scheduled'].includes((await campaignOf(body.id))?.status ?? '') && !String(data.kind).startsWith('welcome')) {
          // Odeslanou zprávu už nelze přepsat, jen zveřejnit v archivu.
          ok(await db.from('nl_campaigns').update({ public_archive: data.public_archive }).eq('id', body.id));
          break;
        }
        if (body.entity === 'post') {
          const current = body.id ? ok(await db.from('pr_posts').select('stage, approved_by').eq('id', body.id).maybeSingle()).data : null;
          if (data.stage === 'published' && !current?.approved_by) {
            // Publikovat smí jen to, co prošlo schválením (COM-004/017).
            if (current?.stage !== 'approval') return jsonError('invalid_status', 409);
            data.approved_by = ctx.user.id;
          }
        }
        ok(body.id ? await db.from(spec.table).update(data).eq('id', body.id) : await db.from(spec.table).insert(data));
        break;
      }
      case 'delete':
        ok(await db.from(ENTITIES[body.entity].table).delete().eq('id', body.id));
        break;
      case 'subscribe':
        await subscribe({ email: body.email, name: body.name, segments: body.segments, lang: 'cs', source: 'admin' });
        break;
      case 'test': {
        const campaign = await campaignOf(body.id);
        if (!campaign || !ctx.user.email) return jsonError('not_found', 404);
        await deliver({ ...campaign, kind: 'assembly', links: blockLinks(campaign.blocks) }, ctx.user.email, { token: '0'.repeat(64), subscriberToken: null, lang: 'cs' });
        break;
      }
      case 'send': {
        const campaign = await campaignOf(body.id);
        if (!campaign || !['newsletter', 'assembly', 'outreach'].includes(campaign.kind)) return jsonError('invalid_status', 409);
        if (body.at && Date.parse(body.at) > Date.now()) {
          const { data } = ok(await db.from('nl_campaigns').update({ status: 'scheduled', scheduled_at: body.at }).eq('id', body.id).in('status', ['draft', 'scheduled']).select('id'));
          if (!data?.length) return jsonError('invalid_status', 409);
        } else {
          const queued = await enqueueCampaign(body.id);
          if (!queued) return jsonError('no_recipients', 409);
          result = { ok: true, count: queued };
        }
        break;
      }
      case 'compose': {
        // Měsíční přehled z nových akcí a článků (COM-027).
        const since = new Date(Date.now() - 31 * 86_400_000).toISOString();
        const [events, articles] = await Promise.all([
          db.from('events').select('slug, title_cs, starts_at').eq('status', 'published').gte('starts_at', new Date().toISOString()).order('starts_at').limit(10),
          db.from('articles').select('slug, title_cs').eq('status', 'published').gte('published_at', since).order('published_at', { ascending: false }).limit(10),
        ]);
        const t = (await getDictionary('cs')).newsletterPage.mail;
        const base = getPublicBaseUrl();
        const block = (type: Block['type'], text: string, url = ''): Block => ({ type, text, url });
        const blocks = [
          block('heading', t.digestEvents),
          ...(events.data ?? []).flatMap((e) => [block('text', `${new Date(e.starts_at as string).toLocaleDateString('cs-CZ', { timeZone: 'Europe/Prague' })} – ${e.title_cs}`), block('button', t.more, `${base}/cs/akce/${e.slug}`)]),
          block('divider', ''),
          block('heading', t.digestNews),
          ...(articles.data ?? []).map((a) => block('button', a.title_cs as string, `${base}/cs/aktuality/${a.slug}`)),
        ];
        ok(await db.from('nl_campaigns').insert({ subject: t.digestSubject, blocks }));
        break;
      }
      case 'notice_mail': {
        // Interní oznámení členům nebo jednomu týmu e-mailem, oddělené od newsletteru (COM-032/044).
        const { data: notice } = ok(await db.from('member_notices').update({ emailed_at: new Date().toISOString() }).eq('id', body.id).is('emailed_at', null).select('title, body, team').maybeSingle());
        if (!notice) return jsonError('invalid_status', 409);
        let query = db.from('profiles').select('email').eq('is_active', true).not('email', 'is', null).limit(2000);
        if (notice.team) {
          const members = ok(await db.from('pr_team_members').select('user_id').eq('team', notice.team)).data ?? [];
          query = query.in('id', members.map((m) => m.user_id as string));
        } else query = query.eq('is_member', true);
        const people = ok(await query).data ?? [];
        let count = 0;
        for (const person of people) {
          await sendMail({ to: [person.email as string], subject: notice.title as string, text: notice.body as string }).then(() => count++).catch((e) => console.error('[pr] oznámení:', e instanceof Error ? e.message : e));
        }
        result = { ok: true, count };
        break;
      }
      case 'team':
        ok(await db.from('pr_team_members').delete().eq('team', body.team));
        if (body.users.length) ok(await db.from('pr_team_members').insert(body.users.map((user_id) => ({ team: body.team, user_id }))));
        break;
      case 'reply': {
        const { data: mail } = ok(await db.from('mail_inbox').select('from_email, subject, replies').eq('id', body.id).maybeSingle());
        if (!mail) return jsonError('not_found', 404);
        await sendMail({ to: [mail.from_email as string], subject: `Re: ${mail.subject}`, text: body.text, replyTo: process.env.INBOX_IMAP_USER });
        ok(await db.from('mail_inbox').update({ status: 'done', replies: [...(mail.replies as unknown[]), { at: new Date().toISOString(), by: ctx.profile.full_name ?? '', text: body.text }] }).eq('id', body.id));
        break;
      }
      case 'inbox':
        ok(await db.from('mail_inbox').update({ status: body.status, assignee: body.assignee }).eq('id', body.id));
        break;
    }
    await logAdminAction(ctx, { action: `pr.${body.action}`, targetType: 'newsletter', targetId: ('id' in body && body.id) || 'newsletter' });
    return NextResponse.json(result, { headers: NO_STORE_HEADERS });
  } catch (error) {
    if ((error as { code?: string }).code === '23505') return jsonError('already_exists', 409);
    return authErrorResponse(error, 'admin/pr');
  }
}
