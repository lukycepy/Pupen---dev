/** Modul Veřejné ankety: sdílené konstanty, typy a čisté funkce (klient i server). */
export const POLLS_MODULE = 'polls' as const;
export const POLL_KINDS = ['choice', 'date', 'photo', 'scale'] as const;
export type PollKind = (typeof POLL_KINDS)[number];
export const POLL_AUDIENCES = ['public', 'members'] as const;
export type PollAudience = (typeof POLL_AUDIENCES)[number];
export const POLL_VOTE_MODES = ['device', 'account'] as const;
export type PollVoteMode = (typeof POLL_VOTE_MODES)[number];
export const POLL_RESULTS = ['always', 'after_vote', 'after_close', 'hidden'] as const;
export type PollResults = (typeof POLL_RESULTS)[number];
export const POLL_STATUSES = ['draft', 'open', 'closed'] as const;
export type PollStatus = (typeof POLL_STATUSES)[number];
export const POLL_MAX_OPTIONS = 30;
export const POLL_DEVICE_COOKIE = 'pupen_poll_device';

export type PollOption = { id: string; label_cs: string; label_en: string; image_url: string | null; starts_at: string | null; ends_at: string | null; position: number };

export type Poll = {
  id: string;
  slug: string;
  title_cs: string;
  title_en: string;
  description_cs: string;
  description_en: string;
  kind: PollKind;
  audience: PollAudience;
  vote_mode: PollVoteMode;
  multiple: boolean;
  max_choices: number;
  results_visibility: PollResults;
  status: PollStatus;
  opens_at: string | null;
  closes_at: string | null;
  calendar_entry_id: string | null;
  created_at: string;
  updated_at: string;
};

export type PollTally = { voters: number; options: Record<string, number> };

/** Veřejný pohled na anketu: výsledky jen když je smí návštěvník vidět. */
export type PublicPoll = Poll & { options: PollOption[]; open: boolean; hasVoted: boolean; results: PollTally | null };

export const POLL_COLUMNS =
  'id, slug, title_cs, title_en, description_cs, description_en, kind, audience, vote_mode, multiple, max_choices, results_visibility, status, opens_at, closes_at, calendar_entry_id, created_at, updated_at';
export const POLL_OPTION_COLUMNS = 'id, label_cs, label_en, image_url, starts_at, ends_at, position';

/** Skutečný stav: otevřená anketa po `closes_at` se chová jako uzavřená (bez cronu). */
export function isPollOpen(poll: Pick<Poll, 'status' | 'opens_at' | 'closes_at'>, now = new Date()): boolean {
  if (poll.status !== 'open') return false;
  if (poll.opens_at && now < new Date(poll.opens_at)) return false;
  if (poll.closes_at && now >= new Date(poll.closes_at)) return false;
  return true;
}

export function isPollFinished(poll: Pick<Poll, 'status' | 'closes_at'>, now = new Date()): boolean {
  return poll.status === 'closed' || (poll.status === 'open' && !!poll.closes_at && now >= new Date(poll.closes_at));
}

export function canSeeResults(poll: Pick<Poll, 'results_visibility' | 'status' | 'closes_at'>, hasVoted: boolean, now = new Date()): boolean {
  switch (poll.results_visibility) {
    case 'always':
      return true;
    case 'after_vote':
      return hasVoted || isPollFinished(poll, now);
    case 'after_close':
      return isPollFinished(poll, now);
    default:
      return false;
  }
}

export function pollTitle(poll: Pick<Poll, 'title_cs' | 'title_en'>, lang: string): string {
  return lang === 'en' && poll.title_en.trim() ? poll.title_en : poll.title_cs;
}
export function pollDescription(poll: Pick<Poll, 'description_cs' | 'description_en'>, lang: string): string {
  return lang === 'en' && poll.description_en.trim() ? poll.description_en : poll.description_cs;
}
export function optionLabel(option: Pick<PollOption, 'label_cs' | 'label_en'>, lang: string): string {
  return lang === 'en' && option.label_en.trim() ? option.label_en : option.label_cs;
}

/** Výchozí možnosti ankety spokojenosti (VOT-028), stupnice 1–5. */
export function scaleOptions(labels: { cs: string[]; en: string[] }): Array<Pick<PollOption, 'label_cs' | 'label_en'>> {
  return [0, 1, 2, 3, 4].map((i) => ({ label_cs: `${i + 1} – ${labels.cs[i]}`, label_en: `${i + 1} – ${labels.en[i]}` }));
}

/** Možnosti s počty seřazené od vítěze (u stupnice zachová pořadí). */
export function rankedResults(poll: Pick<Poll, 'kind'>, options: PollOption[], tally: PollTally): Array<{ option: PollOption; votes: number; share: number }> {
  const total = Object.values(tally.options).reduce((a, b) => a + b, 0);
  const rows = options.map((option) => {
    const votes = tally.options[option.id] ?? 0;
    return { option, votes, share: total ? votes / total : 0 };
  });
  return poll.kind === 'scale' ? rows.sort((a, b) => a.option.position - b.option.position) : rows.sort((a, b) => b.votes - a.votes || a.option.position - b.option.position);
}

/** Vítězná možnost (při shodě žádná, rozhoduje správce). */
export function pollWinner(options: PollOption[], tally: PollTally): PollOption | null {
  let best: PollOption | null = null;
  let bestVotes = 0;
  let tie = false;
  for (const o of options) {
    const v = tally.options[o.id] ?? 0;
    if (v > bestVotes) {
      best = o;
      bestVotes = v;
      tie = false;
    } else if (v === bestVotes && v > 0) tie = true;
  }
  return tie ? null : best;
}

/** Průměr stupnice 1–5 (VOT-028). */
export function scaleAverage(options: PollOption[], tally: PollTally): number | null {
  const sorted = [...options].sort((a, b) => a.position - b.position);
  let sum = 0;
  let count = 0;
  sorted.forEach((o, i) => {
    const v = tally.options[o.id] ?? 0;
    sum += (i + 1) * v;
    count += v;
  });
  return count ? sum / count : null;
}

function escapeXml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c] as string);
}

function wrap(text: string, max: number, lines = 2): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let line = '';
  for (const w of words) {
    if ((line ? `${line} ${w}` : w).length > max && line) {
      out.push(line);
      line = w;
    } else line = line ? `${line} ${w}` : w;
  }
  if (line) out.push(line);
  if (out.length > lines) {
    const cut = out.slice(0, lines);
    cut[lines - 1] = `${cut[lines - 1].slice(0, max - 1)}…`;
    return cut;
  }
  return out;
}

/**
 * Graf výsledků jako SVG 1080×1920 (Instagram Stories, VOT-039). Bez externích fontů a obrázků,
 * takže jde v prohlížeči převést přes canvas na PNG.
 */
export function buildPollChartSvg(input: { title: string; rows: Array<{ label: string; votes: number; share: number }>; footer: string; votesLabel: string; dark?: boolean }): string {
  const W = 1080;
  const H = 1920;
  const bg = input.dark ? '#000000' : '#ffffff';
  const fg = input.dark ? '#ffffff' : '#000000';
  const green = input.dark ? '#22c55e' : '#16a34a';
  const muted = input.dark ? '#a8a29e' : '#57534e';
  const rows = input.rows.slice(0, 8);
  const titleLines = wrap(input.title, 26, 3);
  let y = 260;
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`,
    `<rect width="${W}" height="${H}" fill="${bg}"/>`,
    `<rect x="40" y="40" width="${W - 80}" height="${H - 80}" rx="64" fill="none" stroke="${fg}" stroke-width="6"/>`,
    `<text x="110" y="180" font-family="Montserrat, Inter, Arial, sans-serif" font-size="34" font-weight="900" letter-spacing="6" fill="${green}">PUPEN</text>`,
  ];
  for (const line of titleLines) {
    parts.push(`<text x="110" y="${y}" font-family="Montserrat, Inter, Arial, sans-serif" font-size="68" font-weight="800" fill="${fg}">${escapeXml(line)}</text>`);
    y += 84;
  }
  y += 70;
  const barW = W - 220;
  for (const row of rows) {
    const label = wrap(row.label, 34, 1)[0] ?? '';
    parts.push(`<text x="110" y="${y}" font-family="Inter, Arial, sans-serif" font-size="40" font-weight="700" fill="${fg}">${escapeXml(label)}</text>`);
    y += 26;
    parts.push(`<rect x="110" y="${y}" width="${barW}" height="64" rx="20" fill="none" stroke="${fg}" stroke-width="4"/>`);
    const fill = Math.max(0, Math.round((barW - 8) * row.share));
    if (fill > 0) parts.push(`<rect x="114" y="${y + 4}" width="${fill}" height="56" rx="16" fill="${green}"/>`);
    parts.push(`<text x="${110 + barW}" y="${y + 120}" text-anchor="end" font-family="Inter, Arial, sans-serif" font-size="34" font-weight="800" fill="${muted}">${Math.round(row.share * 100)} % · ${row.votes} ${escapeXml(input.votesLabel)}</text>`);
    y += 170;
  }
  parts.push(`<text x="${W / 2}" y="${H - 110}" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="32" font-weight="700" fill="${muted}">${escapeXml(input.footer)}</text>`);
  parts.push('</svg>');
  return parts.join('');
}
