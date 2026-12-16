/** Sandbox a produkce nesmí sdílet tajemství (SEC-031). Vypisuje jen názvy klíčů, nikdy hodnoty. */
import fs from 'node:fs';

const [a, b] = process.argv.slice(2);
if (!a || !b) {
  console.error('Použití: node check-secrets-separation.mjs <sandbox.env> <produkce.env>');
  process.exit(2);
}
const read = (file) => Object.fromEntries([...fs.readFileSync(file, 'utf8').matchAll(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"\n]*)"?\s*$/gm)].map((m) => [m[1], m[2]]));
const one = read(a);
const two = read(b);
const shared = Object.keys(one).filter((k) => /KEY|SECRET|PASS|TOKEN|DATABASE_URL/.test(k) && !/^NEXT_PUBLIC_|PUBLIC_KEY/.test(k) && one[k] && one[k] === two[k]);
console.log(shared.length ? `Sdílená tajemství: ${shared.join(', ')}` : 'Žádné sdílené tajemství.');
process.exit(shared.length ? 1 : 0);
