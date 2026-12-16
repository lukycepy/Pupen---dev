import { createHash } from 'node:crypto';
import { issueDocument } from '@/lib/office-server';
import { statfs, readFile } from 'node:fs/promises';
import os from 'node:os';
import tls from 'node:tls';
import { jobOn, jobValue, lines, monthDay, watchableUrl, type AutomationConfig, type AutomationKey, type Rule } from '@/lib/automation';
import { loadSummary } from '@/lib/analytics-server';
import { todayPrague } from '@/lib/calendar';
import { inBatches } from '@/lib/cron';
import { loadFinConfig } from '@/lib/finance-server';
import { fmt } from '@/lib/format';
import { getDictionary } from '@/lib/get-dictionary';
import { csvCell } from '@/lib/inventory';
import { flushOutbox } from '@/lib/mail-outbox';
import { sendMail } from '@/lib/mailer';
import { mailcow, mailcowConfigured } from '@/lib/mailcow';
import { renderPdf } from '@/lib/office-pdf';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { getServerSupabase } from '@/lib/supabase-server';

const DAY = 86_400_000;
const db = () => getServerSupabase();
const mailText = async () => (await getDictionary('cs')).automationMail;

async function emails(filter: 'superadmins' | 'board' | 'members'): Promise<string[]> {
  let q = db().from('profiles').select('email').eq('is_active', true).limit(2000);
  q = filter === 'superadmins' ? q.eq('role', 'superadmin') : filter === 'board' ? q.in('role', ['admin', 'superadmin']) : q.eq('is_member', true);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []).map((r) => r.email as string).filter((e) => e?.includes('@'));
}

/** Každému zvlášť, ať příjemci nevidí cizí adresy. */
const mailEach = (to: string[], subject: string, text: string) =>
  inBatches(to, 10, 1000, (email) => sendMail({ to: [email], subject, text, retry: true }).catch((e) => console.error('[automation] e-mail:', e instanceof Error ? e.message : e)));

async function task(title: string, description = '', extra: Record<string, unknown> = {}) {
  const { error } = await db().from('tasks').insert({ title: title.slice(0, 200), description: description.slice(0, 8000), position: Date.now(), ...extra });
  if (error) throw error;
}

/** Zabere období; false = už se v něm běželo. */
async function claim(key: string, period: string): Promise<boolean> {
  const { error } = await db().from('automation_runs').insert({ key, period });
  if (error && error.code !== '23505') throw error;
  return !error;
}

// ---------------------------------------------------------------------------
// Události z fronty
// ---------------------------------------------------------------------------
type Queued = { id: number; trigger: Rule['trigger']; ref_id: string };

async function describe(q: Queued): Promise<{ name: string; email?: string }> {
  if (q.trigger === 'member_approved' || q.trigger === 'member_ended') {
    const { data } = await db().from('profiles').select('full_name, username, email').eq('id', q.ref_id).maybeSingle();
    return { name: (data?.full_name || data?.username || data?.email || q.ref_id) as string, email: data?.email as string | undefined };
  }
  const table = q.trigger === 'article_published' ? 'articles' : 'events';
  const { data } = await db().from(table).select('title_cs').eq('id', q.ref_id).maybeSingle();
  return { name: (data?.title_cs as string) ?? q.ref_id };
}

async function offboard(userId: string, name: string) {
  const t = await mailText();
  const { data } = await db().from('profiles').select('role').eq('id', userId).maybeSingle();
  if (data && data.role !== 'superadmin') {
    for (const r of await Promise.all([
      db().from('profiles').update({ role: 'member', module_permissions: {} }).eq('id', userId),
      db().from('admin_role_assignments').delete().eq('user_id', userId),
      db().from('permission_delegations').delete().eq('to_user', userId),
      db().from('task_assignees').delete().eq('user_id', userId),
    ])) if (r.error) console.error('[automation] offboarding:', r.error.message);
  }
  await task(fmt(t.offboardTask, { name }), t.offboardChecklist, { priority: 'high', team: 'it' });
}

export async function processQueue(config: AutomationConfig): Promise<number> {
  const { data, error } = await db().from('automation_queue').select('id, trigger, ref_id').order('id').limit(100);
  if (error) throw error;
  const t = await mailText();
  let done = 0;
  for (const q of (data ?? []) as Queued[]) {
    // Smazání před zpracováním: raději jednou vynechat než poslat dvakrát.
    const taken = await db().from('automation_queue').delete().eq('id', q.id).select('id');
    if (!taken.data?.length) continue;
    try {
      const { name, email } = await describe(q);
      if (q.trigger === 'member_approved' && jobOn(config, 'onboarding')) {
        if (email) await mailEach([email], t.welcomeSubject, `${fmt(t.welcomeText, { name, url: `${getPublicBaseUrl()}/cs/clen` })}\n\n${jobValue(config, 'onboarding')}`.trim());
        await task(fmt(t.onboardTask, { name }), t.onboardChecklist, { team: 'leadership' });
      }
      if (q.trigger === 'member_ended' && jobOn(config, 'offboarding')) await offboard(q.ref_id, name);
      if (q.trigger === 'event_created' && jobOn(config, 'event_checklist')) {
        const items = lines(jobValue(config, 'event_checklist') || t.checklist).slice(0, 40);
        const res = await db().from('event_checklist_items').insert(items.map((title) => ({ event_id: q.ref_id, title: title.slice(0, 200) })));
        if (res.error) throw res.error;
      }
      for (const rule of config.rules.filter((r) => r.trigger === q.trigger)) {
        const text = rule.text.replaceAll('{name}', name);
        if (rule.action === 'task') await task(text);
        else await mailEach(lines(rule.to).filter((e) => e.includes('@')).slice(0, 10), text.slice(0, 150), text);
      }
      done++;
    } catch (e) {
      console.error(`[automation] ${q.trigger}:`, e instanceof Error ? e.message : e);
    }
  }
  return done;
}

// ---------------------------------------------------------------------------
// Periodické úlohy: vrací true, když něco udělala.
// ---------------------------------------------------------------------------
type Ctx = { config: AutomationConfig; today: string; now: Date; t: Awaited<ReturnType<typeof mailText>>; base: string };

const isMonday = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay() === 1;
const previousMonth = (day: string) => new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7);

async function monthTransactions(month: string) {
  const end = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1)).toISOString().slice(0, 10);
  const { data, error } = await db().from('fin_transactions').select('booked_on, amount, category, description, counterparty, vs').gte('booked_on', `${month}-01`).lt('booked_on', end).order('booked_on').limit(5000);
  if (error) throw error;
  return data ?? [];
}

/** Změna stavu se ohlásí jen jednou (pád a zotavení). */
async function alertOnChange(c: Ctx, key: string, problems: string[]) {
  const stateKey = `automation.state.${key}`;
  const { data } = await db().from('site_settings').select('value').eq('key', stateKey).maybeSingle();
  const next = problems.join('\n');
  if ((data?.value ?? '') === next) return false;
  await db().from('site_settings').upsert({ key: stateKey, value: next, is_public: false }, { onConflict: 'key' });
  await mailEach(await emails('superadmins'), c.t.alertSubject, next || c.t.alertResolved);
  return true;
}

async function certificateExpiry(host: string): Promise<number | null> {
  return new Promise((resolve) => {
    const socket = tls.connect({ host, port: 443, servername: host, timeout: 8000 }, () => {
      const to = Date.parse(socket.getPeerCertificate().valid_to);
      socket.destroy();
      resolve(Number.isNaN(to) ? null : Math.floor((to - Date.now()) / DAY));
    });
    socket.on('error', () => resolve(null));
    socket.on('timeout', () => { socket.destroy(); resolve(null); });
  });
}

async function brokenLinks(base: string): Promise<string[]> {
  const get = (url: string) => fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(8000) });
  const sitemap = await (await get(`${base}/sitemap.xml`)).text();
  const pages = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname).slice(0, 80);
  const found = new Map<string, string>();
  for (const page of pages) {
    const html = await (await get(base + page)).text();
    for (const [, href] of html.matchAll(/href="(\/[^"#?]*)/g)) if (!href.startsWith('/_next') && !href.startsWith('//')) found.set(href, page);
  }
  const broken: string[] = [];
  await inBatches([...found].slice(0, 300), 5, 200, async ([href, page]) => {
    const status = await get(base + href).then((r) => r.status, () => 0);
    if (status === 404 || status >= 500 || status === 0) broken.push(`${status} ${href} (na ${page})`);
  });
  return broken;
}

const JOBS: Partial<Record<AutomationKey, (c: Ctx) => Promise<boolean>>> = {
  // Certifikát každému organizátorovi (směna s účtem) proběhlé akce, jen jednou a s e-mailem v příloze.
  async organizer_certificates() {
    const since = new Date(Date.now() - 14 * DAY).toISOString();
    const shifts = (await db().from('event_organizer_shifts').select('user_id, event:events!inner(id, title_cs, starts_at, status)').not('user_id', 'is', null).eq('event.status', 'finished').gte('event.starts_at', since).limit(200)).data ?? [];
    const template = (await db().from('doc_templates').select('*').eq('key', 'organizer_certificate').maybeSingle()).data;
    if (!template) return false;
    const done = new Set<string>();
    let sent = false;
    for (const s of shifts) {
      const event = s.event as unknown as { id: string; title_cs: string };
      const key = `${event.id}:${s.user_id}`;
      if (done.has(key)) continue;
      done.add(key);
      const exists = (await db().from('doc_issued').select('id').eq('template_key', 'organizer_certificate').eq('event_id', event.id).eq('user_id', s.user_id).limit(1).maybeSingle()).data;
      if (exists) continue;
      const person = (await db().from('profiles').select('full_name, email').eq('id', s.user_id).maybeSingle()).data;
      if (!person?.full_name) continue;
      const { pdf, issued } = await issueDocument({ template: template as never, lang: 'cs', values: { jmeno: person.full_name, akce: event.title_cs }, stamp: false, userId: s.user_id as string, eventId: event.id, createdBy: null as never });
      if (person.email) await sendMail({ to: [person.email], subject: `Certifikát: ${event.title_cs}`, text: `Díky za pomoc s akcí ${event.title_cs}.`, attachments: [{ filename: `certifikat-${issued.number}.pdf`, content: pdf, contentType: 'application/pdf' }], retry: true }).catch(() => {});
      sent = true;
    }
    return sent;
  },

  async retry() {
    return (await flushOutbox()).sent > 0;
  },
  async dues(c) {
    if (c.today.slice(5) !== monthDay(jobValue(c.config, 'dues').split('\n')[0], '10-01') || !(await claim('dues', c.today.slice(0, 4)))) return false;
    await mailEach(await emails('members'), c.t.duesSubject, `${c.t.duesText}\n\n${jobValue(c.config, 'dues').split('\n').slice(1).join('\n')}`.trim());
    return true;
  },
  async annual_review(c) {
    if (c.today.slice(5) !== monthDay(jobValue(c.config, 'annual_review'), '09-15') || !(await claim('annual_review', c.today.slice(0, 4)))) return false;
    await mailEach(await emails('members'), c.t.reviewSubject, fmt(c.t.reviewText, { url: `${c.base}/cs/clen` }));
    return true;
  },
  async birthdays(c) {
    const { data, error } = await db().from('profiles').select('id, email, full_name, birth_date').eq('birthday_greetings', true).eq('is_member', true).not('birth_date', 'is', null).limit(3000);
    if (error) throw error;
    let sent = false;
    for (const p of data ?? []) {
      if ((p.birth_date as string).slice(5) !== c.today.slice(5) || !(await claim('birthdays', `${c.today.slice(0, 4)}:${p.id}`))) continue;
      await mailEach([p.email as string], c.t.birthdaySubject, fmt(c.t.birthdayText, { name: (p.full_name as string) || '' }));
      sent = true;
    }
    return sent;
  },
  async pr_reminder(c) {
    const days = Math.min(Math.max(Number(jobValue(c.config, 'pr_reminder')) || 14, 1), 90);
    const { data, error } = await db().from('events').select('id, title_cs, starts_at').is('cover_image_url', null).in('status', ['planned', 'registration_open']).is('deleted_at', null).gt('starts_at', c.now.toISOString()).lte('starts_at', new Date(c.now.getTime() + days * DAY).toISOString()).limit(20);
    if (error) throw error;
    let added = false;
    for (const e of data ?? []) {
      if (!(await claim('pr_reminder', e.id as string))) continue;
      await task(fmt(c.t.posterTask, { event: e.title_cs as string }), '', { team: 'pr', priority: 'high', event_id: e.id, due_date: (e.starts_at as string).slice(0, 10) });
      added = true;
    }
    return added;
  },
  async weekly_digest(c) {
    if (!isMonday(c.today) || !(await claim('weekly_digest', c.today))) return false;
    const [events, tasks, members] = await Promise.all([
      db().from('events').select('title_cs, starts_at').gte('starts_at', c.now.toISOString()).lte('starts_at', new Date(c.now.getTime() + 14 * DAY).toISOString()).is('deleted_at', null).order('starts_at').limit(20),
      db().from('tasks').select('title, due_date').neq('status', 'done').lte('due_date', new Date(c.now.getTime() + 7 * DAY).toISOString().slice(0, 10)).order('due_date').limit(30),
      db().from('profiles').select('id', { count: 'exact', head: true }).eq('is_member', true),
    ]);
    const list = (rows: string[]) => (rows.length ? rows.map((r) => `- ${r}`).join('\n') : '-');
    await mailEach(await emails('board'), c.t.digestSubject, fmt(c.t.digestText, {
      events: list((events.data ?? []).map((e) => `${(e.starts_at as string).slice(0, 10)} ${e.title_cs}`)),
      tasks: list((tasks.data ?? []).map((x) => `${x.due_date} ${x.title}`)),
      members: members.count ?? 0,
    }));
    return true;
  },
  async finance_report(c) {
    const month = previousMonth(c.today);
    if (!(await claim('finance_report', month))) return false;
    const rows = await monthTransactions(month);
    const [accounts, all] = await Promise.all([db().from('fin_accounts').select('opening_balance'), db().from('fin_transactions').select('amount').limit(50000)]);
    const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
    const amounts = rows.map((r) => Number(r.amount));
    const to = (await loadFinConfig()).treasurer_emails;
    await mailEach(to.length ? to : await emails('superadmins'), fmt(c.t.financeSubject, { month }), fmt(c.t.financeText, {
      income: sum(amounts.filter((a) => a > 0)),
      expense: -sum(amounts.filter((a) => a < 0)),
      balance: sum((accounts.data ?? []).map((a) => Number(a.opening_balance))) + sum((all.data ?? []).map((a) => Number(a.amount))),
    }));
    return true;
  },
  async accounting_export(c) {
    const month = previousMonth(c.today);
    if (!(await claim('accounting_export', month))) return false;
    const rows = await monthTransactions(month);
    const csv = [['datum', 'castka', 'kategorie', 'popis', 'protistrana', 'vs'], ...rows.map((r) => [r.booked_on, r.amount, r.category, r.description, r.counterparty, r.vs])].map((r) => r.map(csvCell).join(';')).join('\r\n');
    const res = await db().storage.from('automation-exports').upload(`ucetnictvi-${month}.csv`, Buffer.from(`﻿${csv}`), { contentType: 'text/csv', upsert: true });
    if (res.error) throw res.error;
    return true;
  },
  async newsletter_draft(c) {
    const month = c.today.slice(0, 7);
    if (!(await claim('newsletter_draft', month))) return false;
    const [events, articles] = await Promise.all([
      db().from('events').select('slug, title_cs, starts_at').gte('starts_at', c.now.toISOString()).eq('visibility', 'public').neq('status', 'draft').is('deleted_at', null).order('starts_at').limit(6),
      db().from('articles').select('slug, title_cs').eq('status', 'published').gte('published_at', new Date(c.now.getTime() - 31 * DAY).toISOString()).is('deleted_at', null).limit(6),
    ]);
    const block = (type: string, text: string, url = '') => ({ type, text, url });
    const blocks = [
      block('heading', c.t.newsletterEvents),
      ...(events.data ?? []).map((e) => block('button', `${(e.starts_at as string).slice(0, 10)} ${e.title_cs}`, `${c.base}/cs/akce/${e.slug}`)),
      block('heading', c.t.newsletterNews),
      ...(articles.data ?? []).map((a) => block('button', a.title_cs as string, `${c.base}/cs/aktuality/${a.slug}`)),
    ];
    const res = await db().from('nl_campaigns').insert({ subject: fmt(c.t.newsletterSubject, { month }), blocks });
    if (res.error) throw res.error;
    return true;
  },
  async year_review(c) {
    if (c.today.slice(5) !== monthDay(jobValue(c.config, 'year_review'), '06-30') || !(await claim('year_review', c.today.slice(0, 4)))) return false;
    const s = await loadSummary(365);
    const body = fmt(c.t.yearBody, { events: s.events, members: s.members, registrations: s.funnel.registrations, attended: s.funnel.attended, participants: s.retention[0] });
    const pdf = await renderPdf({ title: c.t.yearTitle, body });
    await inBatches(await emails('board'), 10, 1000, (to) => sendMail({ to: [to], subject: c.t.yearTitle, text: body, attachments: [{ filename: 'pupen-v-cislech.pdf', content: pdf, contentType: 'application/pdf' }], retry: true }).catch(() => {}));
    return true;
  },
  async healthcheck(c) {
    const problems: string[] = [];
    const ping = await db().from('module_settings').select('module_key').limit(1).then((r) => !r.error, () => false);
    if (!ping) problems.push('Supabase/Postgres');
    if (!(await fetch(`${c.base}/api/health`, { signal: AbortSignal.timeout(8000) }).then((r) => r.ok, () => false))) problems.push('Web /api/health');
    if (mailcowConfigured() && !(await mailcow('get/status/version').then(() => true, () => false))) problems.push('Mailcow');
    return alertOnChange(c, 'health', problems);
  },
  async server_watch(c) {
    const problems: string[] = [];
    const disk = await statfs('/');
    const used = 1 - disk.bavail / disk.blocks;
    if (used > 0.85) problems.push(`Disk ${Math.round(used * 100)} %`);
    const meminfo = await readFile('/proc/meminfo', 'utf8').catch(() => '');
    const available = Number(meminfo.match(/MemAvailable:\s+(\d+)/)?.[1]) * 1024 || os.freemem();
    if (available < os.totalmem() * 0.08) problems.push('RAM: málo volné paměti');
    if (os.loadavg()[2] > os.cpus().length * 1.5) problems.push('CPU: dlouhodobě vysoká zátěž');
    return alertOnChange(c, 'server', problems);
  },
  async page_watch(c) {
    if (!(await claim('page_watch', c.now.toISOString().slice(0, 13)))) return false;
    const changed: string[] = [];
    for (const url of lines(jobValue(c.config, 'page_watch')).filter(watchableUrl).slice(0, 10)) {
      const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10_000) }).catch(() => null);
      if (!res?.ok) continue;
      const body = Buffer.from(await res.arrayBuffer()).subarray(0, 2_000_000);
      const hash = createHash('sha256').update(res.headers.get('content-type')?.includes('html') ? body.toString('utf8').replace(/<script[\s\S]*?<\/script>|<[^>]+>|\s+/g, ' ') : body).digest('hex');
      const key = `automation.state.page.${createHash('sha256').update(url).digest('hex').slice(0, 16)}`;
      const { data } = await db().from('site_settings').select('value').eq('key', key).maybeSingle();
      if (data?.value && data.value !== hash) changed.push(url);
      await db().from('site_settings').upsert({ key, value: hash, is_public: false }, { onConflict: 'key' });
    }
    if (changed.length) await mailEach(await emails('board'), c.t.pageSubject, changed.join('\n'));
    return changed.length > 0;
  },
  async broken_links(c) {
    if (!isMonday(c.today) || !(await claim('broken_links', c.today))) return false;
    const broken = await brokenLinks(c.base);
    if (broken.length) await mailEach(await emails('superadmins'), c.t.linksSubject, broken.join('\n'));
    return true;
  },
  async expiry(c) {
    if (!isMonday(c.today) || !(await claim('expiry', c.today))) return false;
    const soon: string[] = [];
    const limit = new Date(c.now.getTime() + 30 * DAY).toISOString().slice(0, 10);
    const contracts = await db().from('partner_contracts').select('title, ends_on').gte('ends_on', c.today).lte('ends_on', limit).limit(50);
    for (const x of contracts.data ?? []) soon.push(`${x.ends_on} ${x.title}`);
    const domain = jobValue(c.config, 'expiry');
    if (/^\d{4}-\d{2}-\d{2}$/.test(domain) && domain <= limit) soon.push(`${domain} doména`);
    const ssl = c.base.startsWith('https://') ? await certificateExpiry(new URL(c.base).hostname) : null;
    if (ssl !== null && ssl < 21) soon.push(`SSL certifikát vyprší za ${ssl} dní`);
    if (soon.length) await mailEach(await emails('board'), c.t.expirySubject, soon.join('\n'));
    return soon.length > 0;
  },
  async stock(c) {
    if (!isMonday(c.today) || !(await claim('stock', c.today))) return false;
    const { data, error } = await db().from('inv_items').select('name, quantity, min_quantity').gt('min_quantity', 0).limit(1000);
    if (error) throw error;
    const low = (data ?? []).filter((i) => (i.quantity as number) <= (i.min_quantity as number)).map((i) => `- ${i.name}: ${i.quantity} (min. ${i.min_quantity})`);
    if (low.length) await mailEach(await emails('board'), c.t.stockSubject, low.join('\n'));
    return low.length > 0;
  },
  async mailcow_alias(c) {
    const address = jobValue(c.config, 'mailcow_alias').toLowerCase();
    if (!mailcowConfigured() || !/^[^@\s]+@[^@\s]+$/.test(address)) return false;
    const goto = (await emails('board')).sort().join(',');
    if (!goto || !(await claim('mailcow_alias', `${c.today}:${createHash('sha256').update(address + goto).digest('hex').slice(0, 16)}`))) return false;
    const all = await mailcow<{ id: number; address: string }[]>('get/alias/all');
    const existing = all.find((a) => a.address === address);
    if (existing) await mailcow('edit/alias', { items: [String(existing.id)], attr: { goto } });
    else await mailcow('add/alias', { address, goto, active: '1' });
    return true;
  },
};

export async function runAutomations(config: AutomationConfig) {
  const now = new Date();
  const today = todayPrague();
  const ctx: Ctx = { config, today, now, t: await mailText(), base: getPublicBaseUrl() };
  const result: Record<string, unknown> = { events: await processQueue(config) };
  const failed: string[] = [];
  for (const [key, job] of Object.entries(JOBS) as [AutomationKey, (c: Ctx) => Promise<boolean>][]) {
    if (!jobOn(config, key)) continue;
    try {
      if (await job(ctx)) result[key] = true;
    } catch (error) {
      failed.push(key);
      console.error(`[automation] ${key}:`, error instanceof Error ? error.message : error);
    }
  }
  await db().from('automation_runs').delete().lt('created_at', new Date(now.getTime() - 800 * DAY).toISOString());
  await db().from('mail_outbox').delete().lt('created_at', new Date(now.getTime() - 7 * DAY).toISOString());
  return { ...result, ...(failed.length ? { failed } : {}) };
}
