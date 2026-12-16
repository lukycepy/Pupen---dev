// DEV-047: zrcadlo nehotových položek checklistu do GitHub Issues.
// Bez argumentu jen vypíše, co by vzniklo; `--create` založí chybějící issues přes přihlášené `gh`.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function openItems(markdown) {
  return [...markdown.matchAll(/^- `\[TODO-[12]\]` \*\*([A-Z]+-\d+)\*\* \([^)]*\) (.+?)(?: — |$)/gm)].map((m) => ({ id: m[1], title: `${m[1]}: ${m[2].trim()}`.slice(0, 200) }));
}

function main() {
  const items = openItems(readFileSync('docs/v3-audit-checklist.md', 'utf8'));
  if (!process.argv.includes('--create')) {
    for (const i of items) console.log(i.title);
    console.log(`\n${items.length} položek; spusť s --create pro založení issues.`);
    return;
  }
  const existing = JSON.parse(execFileSync('gh', ['issue', 'list', '--state', 'all', '--label', 'roadmapa', '--limit', '1000', '--json', 'title'], { encoding: 'utf8' })).map((i) => i.title.split(':')[0]);
  execFileSync('gh', ['label', 'create', 'roadmapa', '--force']);
  for (const i of items.filter((x) => !existing.includes(x.id))) {
    execFileSync('gh', ['issue', 'create', '--title', i.title, '--label', 'roadmapa', '--body', `Položka ${i.id} z docs/v3-audit-checklist.md.`], { stdio: 'inherit' });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
