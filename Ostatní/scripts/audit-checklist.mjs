/** Souhrn stavu auditu (DEV-003): počty po oblastech a stavech z docs/v3-audit-checklist.md. */
import { readFileSync } from 'node:fs';

const counts = {};
for (const m of readFileSync(new URL('../../docs/v3-audit-checklist.md', import.meta.url), 'utf8').matchAll(/^- `\[(DONE|TODO-1|TODO-2|EXCLUDED)\]` \*\*([A-Z]+)-\d+\*\*/gm)) {
  counts[m[2]] ??= { DONE: 0, 'TODO-1': 0, 'TODO-2': 0, EXCLUDED: 0 };
  counts[m[2]][m[1]]++;
}
console.table(counts);
