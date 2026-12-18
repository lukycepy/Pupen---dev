'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Notice from '@/app/components/ui/Notice';
import { inputClass, labelClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { authFetch } from '@/lib/auth-fetch';
import { CERT_KINDS, ONBOARDING_STEPS } from '@/lib/community';
import type { Mine } from '@/lib/community-server';
import { fmt } from '@/lib/format';
import { TEAM_KEYS } from '@/lib/teams';

const card = 'space-y-3 rounded-2xl border-2 border-black p-5 text-sm font-medium dark:border-white';
const TABS = ['me', 'news', 'people', 'info'] as const;

export default function Community() {
  const dict = useDictionary();
  const t = dict.communityPage;
  const teamNames = dict.calendar.teams as Record<string, string>;
  const lang = useLang();
  const client = useQueryClient();
  const [tab, setTab] = useState<(typeof TABS)[number]>('me');
  const query = useQuery({ queryKey: ['community'], queryFn: () => authFetch<Mine>('/api/community'), retry: false });
  const mutation = useMutation({
    mutationFn: (body: unknown) => authFetch('/api/community', { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['community'] }),
  });
  if (query.isPending) return <p className="text-sm font-bold">{t.loading}</p>;
  if (query.isError) return <Notice tone="info">{t.membersOnly}</Notice>;
  const d = query.data;
  const post = (body: unknown) => mutation.mutate(body);
  const busy = mutation.isPending;
  const submit = (make: (get: (k: string) => string) => unknown) => (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    mutation.mutate(make((k) => String(data.get(k) ?? '')), { onSuccess: () => form.reset() });
  };
  const day = (value: string) => new Date(value).toLocaleDateString(lang === 'en' ? 'en-GB' : 'cs-CZ', { timeZone: 'Europe/Prague' });
  const toggle = <T extends string>(list: T[], item: T) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
  const done = d.prefs.onboarding as (typeof ONBOARDING_STEPS)[number][];
  const teams = d.teams as (typeof TEAM_KEYS)[number][];
  const tabs = d.isMember ? TABS : (['people', 'info'] as const);
  const active = (tabs as readonly string[]).includes(tab) ? tab : tabs[0];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        {tabs.map((x) => <button key={x} type="button" aria-pressed={active === x} className={`${smallButtonClass} ${active === x ? 'ring-2 ring-green-500' : ''}`} onClick={() => setTab(x)}>{t.tabs[x]}</button>)}
      </div>
      {mutation.isError ? <Notice tone="error">{t.error}</Notice> : null}

      {active === 'me' ? (
        <>
          <section className={card}>
            <h2 className="text-xl font-extrabold">{fmt(t.score, { points: d.stats.points, level: d.stats.level })}</h2>
            <p>{fmt(t.statsRow, { hours: d.stats.hours, events: d.stats.events, kudos: d.stats.kudos })}</p>
            <p className="flex flex-wrap gap-2">{d.stats.badges.map((b) => <span key={b} className="rounded-full border-2 border-green-600 px-3 py-1 text-xs font-bold">{t.badges[b]}</span>)}</p>
          </section>
          <section className={card}>
            <h2 className="text-xl font-extrabold">{t.wrapped}</h2>
            <p>{fmt(t.statsRow, { hours: d.wrapped.hours, events: d.wrapped.events, kudos: d.wrapped.kudos })}</p>
          </section>
          <section className={card}>
            <h2 className="text-xl font-extrabold">{t.onboarding}</h2>
            {d.buddy ? <p>{fmt(t.buddy, { name: d.buddy })}</p> : null}
            {ONBOARDING_STEPS.map((s) => (
              <label key={s} className="flex gap-2"><input type="checkbox" checked={done.includes(s)} disabled={busy} onChange={() => post({ action: 'onboarding', steps: toggle(done, s) })} />{t.steps[s]}</label>
            ))}
          </section>
          {d.fees.length ? (
            <section className={card}>
              <h2 className="text-xl font-extrabold">{t.fees}</h2>
              {d.fees.map((f) => <p key={f.id as string}>{f.period as string} · {Number(f.amount)} Kč · <strong>{t.feeStatus[f.status as 'paid']}</strong>{f.due_on && f.status === 'unpaid' ? ` · ${day(f.due_on as string)}` : ''}</p>)}
            </section>
          ) : null}
          <section className={card}>
            <h2 className="text-xl font-extrabold">{t.hours}</h2>
            {d.hours.slice(0, 10).map((h) => <p key={h.id as string}>{day(h.worked_on as string)} · {Number(h.hours)} h · {h.note as string} · {h.approved ? t.approved : t.waiting}</p>)}
            <form className="grid gap-2 sm:grid-cols-3" onSubmit={submit((g) => ({ action: 'hours', worked_on: g('worked_on'), hours: Number(g('hours')), note: g('note') }))}>
              <label className={labelClass}>{t.date}<input name="worked_on" type="date" required className={inputClass} /></label>
              <label className={labelClass}>{t.hoursCount}<input name="hours" type="number" required min={0.5} max={24} step={0.5} className={inputClass} /></label>
              <label className={labelClass}>{t.note}<input name="note" maxLength={300} className={inputClass} /></label>
              <button type="submit" className={smallButtonClass} disabled={busy}>{t.add}</button>
            </form>
          </section>
          <section className={card}>
            <h2 className="text-xl font-extrabold">{t.certs}</h2>
            {d.certs.map((c) => (
              <p key={c.id as string} className="flex flex-wrap items-center gap-2">
                {t.certKinds[c.kind as 'isic']} {c.label as string}{c.valid_until ? ` · ${day(c.valid_until as string)}` : ''} · {c.verified ? t.verified : t.waiting}
                <button type="button" className={smallButtonClass} disabled={busy} onClick={() => post({ action: 'cert_delete', id: c.id })}>{t.remove}</button>
              </p>
            ))}
            <form className="grid gap-2 sm:grid-cols-3" onSubmit={submit((g) => ({ action: 'cert', kind: g('kind'), label: g('label'), valid_until: g('valid_until') || null }))}>
              <label className={labelClass}>{t.certKind}<select name="kind" className={inputClass}>{CERT_KINDS.map((k) => <option key={k} value={k}>{t.certKinds[k]}</option>)}</select></label>
              <label className={labelClass}>{t.certLabel}<input name="label" maxLength={120} className={inputClass} /></label>
              <label className={labelClass}>{t.validUntil}<input name="valid_until" type="date" className={inputClass} /></label>
              <button type="submit" className={smallButtonClass} disabled={busy}>{t.add}</button>
            </form>
          </section>
          {d.loans.length ? (
            <section className={card}>
              <h2 className="text-xl font-extrabold">{t.loans}</h2>
              {d.loans.map((l) => <p key={l.id as string}>{(l.items as unknown as { qty: number; item: { name: string } | null }[]).map((i) => `${i.qty}× ${i.item?.name ?? ''}`).join(', ')} · {day(l.ends_at as string)}</p>)}
            </section>
          ) : null}
          <section className={card}>
            <h2 className="text-xl font-extrabold">{t.requests}</h2>
            {d.requests.map((r) => <p key={r.id as string}>{t.requestKinds[r.kind as 'agenda']}: {r.title as string} · <strong>{t.requestStatus[r.status as 'new']}</strong>{r.reply ? ` · ${r.reply}` : ''}</p>)}
            <form className="space-y-2" onSubmit={submit((g) => ({ action: 'request', kind: g('kind'), title: g('title'), body: g('body') }))}>
              <label className={labelClass}>{t.requestKind}<select name="kind" className={inputClass}><option value="agenda">{t.requestKinds.agenda}</option><option value="confirmation">{t.requestKinds.confirmation}</option></select></label>
              <label className={labelClass}>{t.requestTitle}<input name="title" required minLength={3} maxLength={160} className={inputClass} /></label>
              <label className={labelClass}>{t.note}<textarea name="body" rows={3} maxLength={1500} className={inputClass} /></label>
              <button type="submit" className={smallButtonClass} disabled={busy}>{t.send}</button>
            </form>
            <Link href={`/${lang}/clen/proplaceni`} className="block underline">{t.claims}</Link>
          </section>
        </>
      ) : null}

      {active === 'news' ? (
        <>
          <section className={card}>
            <h2 className="text-xl font-extrabold">{t.myTeams}</h2>
            <p>{t.teamsHint}</p>
            {TEAM_KEYS.map((k) => <label key={k} className="flex gap-2"><input type="checkbox" checked={teams.includes(k)} disabled={busy} onChange={() => post({ action: 'teams', teams: toggle(teams, k) })} />{teamNames[k]}</label>)}
          </section>
          <section className={card}>
            <h2 className="text-xl font-extrabold">{t.board}</h2>
            {d.notices.length ? null : <p>{t.nothing}</p>}
            {d.notices.map((n) => (
              <article key={n.id as string} className="space-y-1 rounded-xl border-2 border-black p-3 dark:border-white">
                <p className="font-bold">{n.title as string}</p>
                <p className="whitespace-pre-line">{n.body as string}</p>
                {n.read ? <p className="text-xs">{t.readDone}</p> : <button type="button" className={smallButtonClass} disabled={busy} onClick={() => post({ action: 'read', notice_id: n.id })}>{t.confirmRead}</button>}
              </article>
            ))}
          </section>
          <section className={card}>
            <h2 className="text-xl font-extrabold">{t.goals}</h2>
            {d.goals.length ? null : <p>{t.nothing}</p>}
            {d.goals.map((g) => <p key={g.id as string}>{g.done ? '✓ ' : ''}{teamNames[g.team as string]}: {g.title as string}{g.due_on ? ` · ${day(g.due_on as string)}` : ''}</p>)}
          </section>
        </>
      ) : null}

      {active === 'people' ? (
        <>
          <section className={card}>
            {d.isMember ? <label className="flex gap-2"><input type="checkbox" checked={d.prefs.leaderboard as boolean} disabled={busy} onChange={(e) => post({ action: 'prefs', leaderboard: e.target.checked, alumni_listed: d.prefs.alumni_listed })} />{t.joinLeaderboard}</label> : null}
            <label className="flex gap-2"><input type="checkbox" checked={d.prefs.alumni_listed as boolean} disabled={busy} onChange={(e) => post({ action: 'prefs', leaderboard: d.prefs.leaderboard, alumni_listed: e.target.checked })} />{t.listAlumni}</label>
          </section>
          {d.isMember ? (
            <>
              <section className={card}>
                <h2 className="text-xl font-extrabold">{t.leaderboard}</h2>
                {d.leaderboard.length ? <ol className="list-decimal pl-5">{d.leaderboard.map((r, i) => <li key={i}>{r.name} · {r.points}</li>)}</ol> : <p>{t.nothing}</p>}
              </section>
              <section className={card}>
                <h2 className="text-xl font-extrabold">{t.kudos}</h2>
                {d.kudos.map((k) => <p key={k.id as string}><strong>{k.from}</strong>: {k.message as string}</p>)}
                <form className="space-y-2" onSubmit={submit((g) => ({ action: 'kudos', to_user: g('to_user'), message: g('message') }))}>
                  <label className={labelClass}>{t.kudosTo}<select name="to_user" required className={inputClass}><option value="">—</option>{d.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
                  <label className={labelClass}>{t.message}<input name="message" required minLength={3} maxLength={300} className={inputClass} /></label>
                  <button type="submit" className={smallButtonClass} disabled={busy}>{t.send}</button>
                </form>
              </section>
              <section className={card}>
                <h2 className="text-xl font-extrabold">{t.invite}</h2>
                <input readOnly aria-label={t.invite} className={inputClass} onFocus={(e) => e.target.select()} value={`https://pupen.org/${lang}/prihlaska?ref=${d.prefs.referral_code}`} />
                <p>{fmt(t.invited, { n: d.referrals })}</p>
              </section>
            </>
          ) : null}
          <section className={card}>
            <h2 className="text-xl font-extrabold">{t.alumni}</h2>
            <p>{d.alumni.length ? d.alumni.join(', ') : t.nothing}</p>
          </section>
        </>
      ) : null}

      {active === 'info' ? (['benefit', 'wiki', 'contact', 'alumni'] as const).map((kind) => {
        const rows = d.pages.filter((p) => p.kind === kind);
        return rows.length ? (
          <section key={kind} className={card}>
            <h2 className="text-xl font-extrabold">{t.pageKinds[kind]}</h2>
            {rows.map((p) => <details key={p.id as string} className="rounded-xl border-2 border-black p-3 dark:border-white"><summary className="cursor-pointer font-bold">{p.title as string}</summary><p className="mt-2 whitespace-pre-line">{p.body as string}</p></details>)}
          </section>
        ) : null;
      }) : null}
    </div>
  );
}
