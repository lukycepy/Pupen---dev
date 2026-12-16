#!/usr/bin/env node
// AUT-048: přehled nasazených změn z lokální git historie → data/deploy-changelog.json (mimo git).
// Běží před každým buildem. Ven jdou jen dny, hrubé oblasti a názvy migrací, nikdy texty commitů ani cesty.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const git = (...a) => execFileSync('git', ['-c', 'core.quotepath=false', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const days = new Map();

function add(date, file) {
  if (!days.has(date)) days.set(date, { areas: new Set(), migrations: new Set() });
  const day = days.get(date);
  const migration = file.match(/^supabase\/migrations\/\d+_([a-z0-9_]+)\.sql$/);
  if (migration) {
    day.migrations.add(migration[1].replace(/_/g, ' '));
    day.areas.add('db');
  } else if (/^app\/(api\/admin|\[lang\]\/admin)\//.test(file)) day.areas.add('admin');
  else if (/^app\/api\//.test(file)) day.areas.add('api');
  else if (/^(app|dictionaries|public|lib)\//.test(file)) day.areas.add('web');
  else if (/^docs\/|\.md$/.test(file)) day.areas.add('docs');
  else day.areas.add('system');
}

try {
  let date = '';
  for (const line of git('log', '-n', '300', '--no-merges', '--date=short', '--name-only', '--format=@%ad').split('\n')) {
    if (line.startsWith('@')) date = line.slice(1);
    else if (line) add(date, line);
  }
  // Rozpracované změny se při nasazení commitují až po buildu, proto patří k dnešku.
  const today = new Date().toISOString().slice(0, 10);
  for (const line of git('status', '--porcelain', '--untracked-files=all').split('\n')) if (line) add(today, line.slice(3).replace(/^"|"$/g, ''));

  const out = [...days]
    .sort(([a], [b]) => b.localeCompare(a))
    .slice(0, 30)
    .map(([d, v]) => ({ date: d, areas: [...v.areas].sort(), migrations: [...v.migrations].sort() }));
  fs.writeFileSync('data/deploy-changelog.json', `${JSON.stringify(out, null, 2)}\n`);
  console.log(`[changelog] ${out.length} dní zapsáno do data/deploy-changelog.json`);
} catch (error) {
  // Changelog nesmí shodit build.
  console.error('[changelog]', error instanceof Error ? error.message : error);
}
