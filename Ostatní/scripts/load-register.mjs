/**
 * Zátěžový test registrace na akci (DEV-015) bez dalších nástrojů.
 *   node Ostatní/scripts/load-register.mjs http://localhost:3000 <slug-testovací-akce> [počet] [souběh]
 * Vytváří skutečné přihlášky na adresy @example.invalid, proto se produkce pupen.org odmítá.
 */
const [base, slug, total = '50', parallel = '10'] = process.argv.slice(2);
if (!base || !slug) {
  console.error('Použití: node load-register.mjs <URL> <slug> [počet] [souběh]');
  process.exit(1);
}
if (/^(www\.)?pupen\.org$/.test(new URL(base).hostname)) {
  console.error('Na produkci se zátěžový test nespouští.');
  process.exit(1);
}

const times = [];
const statuses = {};
let next = 0;
async function worker() {
  while (next < Number(total)) {
    const i = next++;
    const started = performance.now();
    const res = await fetch(`${base}/api/public/events/${slug}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `10.0.${Math.floor(i / 250)}.${(i % 250) + 1}` },
      body: JSON.stringify({ full_name: `Zátěž ${i}`, email: `load-${Date.now()}-${i}@example.invalid`, phone: '', custom_answers: {}, gdpr_consent: true, lang: 'cs', guests: 0 }),
    }).catch(() => null);
    times.push(performance.now() - started);
    const key = res ? res.status : 'chyba';
    statuses[key] = (statuses[key] ?? 0) + 1;
  }
}
await Promise.all(Array.from({ length: Number(parallel) }, worker));
times.sort((a, b) => a - b);
const at = (p) => Math.round(times[Math.min(times.length - 1, Math.floor(times.length * p))]);
console.log({ statuses, p50ms: at(0.5), p95ms: at(0.95), maxMs: at(1) });
