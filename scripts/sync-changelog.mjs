#!/usr/bin/env node
/**
 * Synchronizace changelogu z git historie.
 *
 * Načte commity od posledního zaznamenaného (`meta.lastCommit` v data/changelog.json, příp.
 * data/changelog.auto.json), roztřídí je a připíše nové vydání s dnešním datem a povýšenou verzí.
 *
 * Třídění:
 *   - conventional commits: feat → Přidáno, fix → Opraveno, refactor/chore/perf/style/docs/build/ci/test → Změněno,
 *     remove/revert → Odebráno; `!` nebo „BREAKING CHANGE“ → major verze,
 *   - běžné české zprávy („Sandbox: oprava X, nový Y – úprava Z“): rozdělí se na části a třídí podle slov
 *     (oprava/opraveno/fix → Opraveno, odebráno/odstraněno/zrušeno → Odebráno, přidáno/nový/nová → Přidáno, jinak Změněno).
 *   - interní označení („Vlna 1“, „bezpečnostní vlna 1 a 2“, „Sandbox:“) se z textů odstraní.
 * Verze: major při breaking, minor když je něco Přidáno, jinak patch.
 * Přeskakuje: merge commity, commity s trailerem `Changelog: skip|vX.Y.Z` nebo `[skip changelog]` (ručně kurátorované).
 *
 * Použití:
 *   node scripts/sync-changelog.mjs             # zapíše do data/changelog.json (pro commit)
 *   node scripts/sync-changelog.mjs --auto      # zapíše do data/changelog.auto.json (deploy; soubor je v .gitignore)
 *   node scripts/sync-changelog.mjs --dry-run   # jen vypíše, co by přidal
 *   Volby: --date=YYYY-MM-DD, --since=<commit>
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAIN_FILE = path.join(ROOT, 'data', 'changelog.json');
const AUTO_FILE = path.join(ROOT, 'data', 'changelog.auto.json');

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const option = (name) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : null;
};
const AUTO = flag('auto');
const DRY = flag('dry-run');

const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};
const log = (...m) => console.log('[changelog]', ...m);

// ---------------------------------------------------------------------------------------------
// Verze
// ---------------------------------------------------------------------------------------------
const parseVersion = (v) => (String(v || '').match(/^v(\d+)\.(\d+)\.(\d+)$/) || []).slice(1).map(Number);
const compareVersions = (a, b) => {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  for (let i = 0; i < 3; i += 1) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
};
const bump = (version, level) => {
  const [ma = 0, mi = 0, pa = 0] = parseVersion(version);
  if (level === 'major') return `v${ma + 1}.0.0`;
  if (level === 'minor') return `v${ma}.${mi + 1}.0`;
  return `v${ma}.${mi}.${pa + 1}`;
};

// ---------------------------------------------------------------------------------------------
// Čištění a třídění textů
// ---------------------------------------------------------------------------------------------
const CONVENTIONAL = /^(?<type>[a-z]+)(?:\((?<scope>[^)]*)\))?(?<bang>!)?:\s*(?<subject>.+)$/i;
const TYPE_MAP = {
  feat: 'added',
  feature: 'added',
  add: 'added',
  fix: 'fixed',
  hotfix: 'fixed',
  bugfix: 'fixed',
  security: 'fixed',
  refactor: 'changed',
  chore: 'changed',
  perf: 'changed',
  style: 'changed',
  docs: 'changed',
  build: 'changed',
  ci: 'changed',
  test: 'changed',
  i18n: 'changed',
  ui: 'changed',
  remove: 'removed',
  revert: 'removed',
  deprecate: 'removed',
};

/** Odstraní interní značení (Sandbox:, Vlna N, „bezpečnostní vlna 1 a 2“, „úklid po Vlně 1“). */
export function cleanInternal(text) {
  return String(text || '')
    .replace(/^\s*sandbox\s*:\s*/i, '')
    // `\b` v JS nefunguje kolem české diakritiky → hranice slova přes (^|\s) a příznak `u`.
    .replace(/(^|\s)(bezpe[čc]nostn[íi]\s+)?(audit\s+)?vln[aěyu]\s*\d+(\s*(a|,|–|-)\s*\d+)*(?=$|[\s–\-:,])/giu, '$1')
    .replace(/(^|\s)(opravy|úklid|uklid|dotažení)\s+po\s*(?=[–\-:,]|$)/giu, '$1')
    .replace(/(^|\s)(opravy|úklid|uklid)\s*(?=[–\-:,]|$)/giu, '$1')
    .replace(/\s*[–\-:]\s*(?=[–\-:,]|$)/g, '')
    .replace(/^[\s–\-:,]+|[\s–\-:,]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function classifyCzech(part) {
  const p = part.toLowerCase();
  if (/^(oprav|fix|opraven)|\boprava\b|\bopraveno\b|\bopraven[áéý]\b/.test(p)) return 'fixed';
  if (/\b(odebr|odstran|smaz|zrušen|zrusen|remove)/.test(p)) return 'removed';
  if (/^(přid|pridan|nov[ýáéí]|add|zaveden)|\bpřidán|\bnov[ýáéí]\s/.test(p)) return 'added';
  return 'changed';
}

const AREA_RULES = [
  ['tickets', /vstupen|ticket|wallet|pkpass|qr|check-?in|odbaven/i],
  ['events', /\bakc[eíi]|event|rsvp|waitlist|čekací|registrac/i],
  ['membership', /člen|clen|member|přihlášk|prihlask|application/i],
  ['finance', /faktur|invoice|platb|payment|refund|billing|banka|fio/i],
  ['newsletter', /newsletter|novink|digest/i],
  ['trustbox', /schránk|trust/i],
  ['email', /e-?mail|šablon|smtp|odesílat|doručitel/i],
  ['security', /bezpečn|security|auth|přihláš|login|hesl|password|passkey|totp|2fa|read-?only|rbac|role/i],
  ['admin', /admin|control|dashboard|(^|\s)logy?(\s|$)|csv|export/i],
  ['system', /deploy|build|migrac|db\b|cron|server|config|ci\b/i],
];
const PATH_RULES = [
  ['tickets', /lib\/tickets|wallet|check-in|QRTab|TicketsTab/i],
  ['events', /akce|rsvp|EventsTab|events/i],
  ['membership', /clen|membership|applications|prihlask/i],
  ['finance', /billing|invoice|refund|payment/i],
  ['newsletter', /newsletter/i],
  ['trustbox', /trustbox|trust-box|schranka/i],
  ['email', /lib\/email/i],
  ['security', /security|auth|login|rbac|server-auth/i],
  ['admin', /admin/i],
  ['system', /scripts|migrations|supabase\/|Ostatní|next\.config|package\.json/i],
];

function detectArea(text, files) {
  for (const [area, re] of AREA_RULES) if (re.test(text)) return area;
  const counts = {};
  for (const f of files) for (const [area, re] of PATH_RULES) if (re.test(f)) { counts[area] = (counts[area] || 0) + 1; break; }
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return best ? best[0] : 'web';
}

// Nekapitalizovat identifikátory (tech@pupen.org, sw.js, /login).
const capitalize = (s) => (!s || /^(\/|[^\s]*@|[^\s]*\.[a-z]{1,4}(?=[\s:]|$))/i.test(s) ? s : s.charAt(0).toUpperCase() + s.slice(1));

/** Commit → položky changelogu. */
export function commitToItems(subject, body, files) {
  const items = [];
  let breaking = /BREAKING[ -]CHANGE/.test(body || '');
  const m = String(subject).match(CONVENTIONAL);
  if (m && TYPE_MAP[m.groups.type.toLowerCase()]) {
    if (m.groups.bang) breaking = true;
    const text = cleanInternal(m.groups.subject);
    if (text) items.push({ type: TYPE_MAP[m.groups.type.toLowerCase()], text: capitalize(text) });
  } else {
    // Běžná (česká) zpráva: „Sandbox: X, Y – Z“ → samostatné body.
    // „Opravy … – A, B“ / „Oprava …“ na začátku → všechny části jsou opravy.
    const head = String(subject).replace(/^\s*sandbox\s*:\s*/i, '').split(/\s+[–—]\s+/)[0].toLowerCase();
    const allFixes = /^(opravy|oprava|fix(es)?)(\s|$)/u.test(head);
    const cleaned = cleanInternal(subject);
    const parts = cleaned
      .split(/\s+[–—]\s+|,\s+|;\s+/)
      .map((p) => cleanInternal(p))
      .filter((p) => p.length >= 3);
    for (const part of parts.length ? parts : cleaned ? [cleaned] : []) {
      items.push({ type: allFixes ? 'fixed' : classifyCzech(part), text: capitalize(part) });
    }
  }
  return {
    breaking,
    items: items.map((i) => ({ ...i, area: detectArea(i.text, files) })),
  };
}

// ---------------------------------------------------------------------------------------------
// Hlavní běh
// ---------------------------------------------------------------------------------------------
function isAncestor(commit) {
  try {
    git('merge-base', '--is-ancestor', commit, 'HEAD');
    return true;
  } catch {
    return false;
  }
}

function loadCommits(since, sinceDate) {
  const SEP = '\u001e';
  const FIELD = '\u001f';
  const range = since ? [`${since}..HEAD`] : sinceDate ? ['HEAD', `--since=${sinceDate}T23:59:59`] : ['HEAD', '-n', '30'];
  const raw = git('log', ...range, '--no-merges', '--reverse', `--format=%H${FIELD}%ad${FIELD}%s${FIELD}%b${SEP}`, '--date=short');
  return raw
    .split(SEP)
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map((chunk) => {
      const [hash, date, subject, body = ''] = chunk.split(FIELD);
      let files = [];
      try {
        files = git('show', '--name-only', '--format=', hash).split('\n').filter(Boolean);
      } catch {}
      return { hash, date, subject: subject || '', body, files };
    });
}

function main() {
  const mainData = readJson(MAIN_FILE);
  if (!mainData || !Array.isArray(mainData.releases)) {
    console.error('[changelog] data/changelog.json chybí nebo je neplatný.');
    process.exit(1);
  }
  const autoData = AUTO ? readJson(AUTO_FILE) : null;
  const target = AUTO ? autoData || { meta: { ...mainData.meta }, releases: [] } : mainData;

  // Výchozí bod: novější z lastCommit (hlavní vs. auto soubor), pokud je v historii HEAD.
  const candidates = [option('since'), AUTO ? autoData?.meta?.lastCommit : null, mainData.meta?.lastCommit].filter(Boolean);
  // Nejnovější kandidát = předek HEAD s nejmenším počtem commitů do HEAD.
  let since = option('since') && isAncestor(option('since')) ? option('since') : null;
  let bestDistance = since ? -1 : Infinity;
  for (const c of since ? [] : candidates) {
    if (!isAncestor(c)) continue;
    const distance = Number(git('rev-list', '--count', `${c}..HEAD`));
    if (distance < bestDistance) {
      bestDistance = distance;
      since = c;
    }
  }
  const head = git('rev-parse', 'HEAD');
  if (since && git('rev-parse', since) === head) {
    log('Žádné nové commity (HEAD je už zaznamenaný).');
    return;
  }
  const commits = loadCommits(since, since ? null : mainData.meta?.updatedAt);
  if (!since) log(`lastCommit není v historii HEAD – beru commity od ${mainData.meta?.updatedAt || 'posledních 30'}.`);

  const allVersions = [...mainData.releases, ...(autoData?.releases || [])].map((r) => r.version);
  const latest = allVersions.sort(compareVersions).pop() || 'v0.0.0';

  const items = [];
  const seen = new Set(
    [...mainData.releases, ...(autoData?.releases || [])].flatMap((r) => (r.items || []).map((i) => String(i.text?.cs || '').toLowerCase())),
  );
  let breaking = false;
  let skipped = 0;
  for (const c of commits) {
    if (/^changelog:\s*(skip|v\d+\.\d+\.\d+)/im.test(c.body) || /\[skip changelog\]/i.test(`${c.subject}\n${c.body}`) || /^chore\(changelog\)/i.test(c.subject)) {
      skipped += 1;
      continue;
    }
    const res = commitToItems(c.subject, c.body, c.files);
    breaking = breaking || res.breaking;
    for (const item of res.items) {
      const key = item.text.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      items.push({ type: item.type, area: item.area, access: 'public', text: { cs: item.text, en: item.text }, commit: c.hash.slice(0, 7) });
    }
  }

  if (items.length === 0) {
    log(`Nic k přidání (${commits.length} commitů, ${skipped} přeskočeno jako kurátorované).`);
    if (!DRY && commits.length) {
      target.meta = { ...(target.meta || {}), lastCommit: head, updatedAt: option('date') || new Date().toISOString().slice(0, 10) };
      fs.writeFileSync(AUTO ? AUTO_FILE : MAIN_FILE, `${JSON.stringify(target, null, 2)}\n`);
    }
    return;
  }

  const level = breaking ? 'major' : items.some((i) => i.type === 'added') ? 'minor' : 'patch';
  const version = bump(latest, level);
  const date = option('date') || new Date().toISOString().slice(0, 10);
  const [y, mo, d] = date.split('-').map(Number);
  const release = {
    version,
    date,
    title: { cs: `Aktualizace ${d}. ${mo}. ${y}`, en: `Update ${date}` },
    items,
  };

  if (DRY) {
    log(`Nové vydání ${version} (${date}), ${items.length} položek:`);
    for (const i of items) console.log(`  [${i.type}/${i.area}] ${i.text.cs}  (${i.commit})`);
    return;
  }

  target.releases = [release, ...(target.releases || [])];
  target.meta = { ...(target.meta || {}), lastCommit: head, updatedAt: date };
  fs.writeFileSync(AUTO ? AUTO_FILE : MAIN_FILE, `${JSON.stringify(target, null, 2)}\n`);
  log(`Přidáno vydání ${version} (${items.length} položek) → ${path.relative(ROOT, AUTO ? AUTO_FILE : MAIN_FILE)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    // Changelog nesmí nikdy shodit deploy.
    console.error('[changelog] Chyba synchronizace:', error instanceof Error ? error.message : error);
    process.exit(AUTO ? 0 : 1);
  }
}
