#!/usr/bin/env node
/**
 * Automatická kontrola roadmapy: porovná roadmap_items.auto_checks se skutečností
 * (soubory v repu + tabulky v public schématu) a podle toho upraví progress/status.
 *   0 % -> planned, 1–99 % -> in_progress, 100 % -> done (trigger založí záznam changelogu).
 * Poté doplní veřejnou roadmapu ze skrytého zásobníku (is_public = false) na ROADMAP_PUBLIC_LIMIT (výchozí 25)
 * aktivních položek, podle sort_order a created_at.
 * Použití: node scripts/sync-roadmap.mjs [--dry-run]
 * Env (.env.local / .env): NEXT_PUBLIC_SUPABASE_URL (nebo SUPABASE_URL), SUPABASE_SERVICE_ROLE_KEY.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DRY = process.argv.includes('--dry-run');

for (const name of ['.env', '.env.local']) {
  const file = path.join(ROOT, name);
  if (!fs.existsSync(file)) continue;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    let v = m[2];
    if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1);
    process.env[m[1]] = v; // .env.local (načítá se jako druhý) má přednost
  }
}

const URL_BASE = (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '').replace(/\/$/, '');
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!URL_BASE || !KEY) {
  console.error('Chybí NEXT_PUBLIC_SUPABASE_URL nebo SUPABASE_SERVICE_ROLE_KEY.');
  process.exit(1);
}
const headers = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };

async function rest(pathAndQuery, init = {}) {
  const res = await fetch(`${URL_BASE}/rest/v1/${pathAndQuery}`, { ...init, headers: { ...headers, ...(init.headers || {}) } });
  return res;
}

const tableCache = new Map();
async function tableExists(name) {
  if (!/^[a-z_][a-z0-9_]*$/i.test(name)) return false;
  if (tableCache.has(name)) return tableCache.get(name);
  // PostgREST: existující tabulka -> 200, neexistující -> 404 (PGRST205)
  const res = await rest(`${encodeURIComponent(name)}?select=*&limit=0`);
  const ok = res.status === 200 || res.status === 206;
  if (!ok && res.status !== 404) {
    const body = await res.text();
    if (!/PGRST205|schema cache/i.test(body)) throw new Error(`Kontrola tabulky ${name}: HTTP ${res.status} ${body.slice(0, 120)}`);
  }
  tableCache.set(name, ok);
  return ok;
}

const listRes = await rest('roadmap_items?select=id,title_cs,status,progress,auto_checks&auto_sync=eq.true&status=neq.done');
if (!listRes.ok) {
  console.error(`Načtení roadmapy selhalo: HTTP ${listRes.status} ${(await listRes.text()).slice(0, 200)}`);
  process.exit(1);
}
const items = await listRes.json();

let updated = 0;
let done = 0;
for (const it of items) {
  const files = Array.isArray(it.auto_checks?.files) ? it.auto_checks.files : [];
  const tables = Array.isArray(it.auto_checks?.tables) ? it.auto_checks.tables : [];
  const total = files.length + tables.length;
  if (!total) continue;
  let passed = files.filter((f) => !path.isAbsolute(f) && !f.includes('..') && fs.existsSync(path.join(ROOT, f))).length;
  for (const t of tables) if (await tableExists(t)) passed += 1;
  const progress = Math.round((passed / total) * 100);
  const status = progress === 0 ? 'planned' : progress === 100 ? 'done' : 'in_progress';
  // Ručně nastavený „testing“ se nesnižuje na in_progress, dokud není hotovo
  const nextStatus = status === 'in_progress' && it.status === 'testing' ? 'testing' : status;
  if (it.progress === progress && it.status === nextStatus) continue;
  if (!DRY) {
    const res = await rest(`roadmap_items?id=eq.${it.id}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ progress, status: nextStatus }),
    });
    if (!res.ok) {
      console.error(`Aktualizace „${it.title_cs}“ selhala: HTTP ${res.status} ${(await res.text()).slice(0, 160)}`);
      continue;
    }
  }
  updated += 1;
  if (nextStatus === 'done') done += 1;
}

// Automatické odkrývání zásobníku: doplní veřejné aktivní položky na cílový limit
const limit = Number(process.env.ROADMAP_PUBLIC_LIMIT || 25);
let revealed = 0;
const cntRes = await rest('roadmap_items?select=id&status=neq.done&is_public=eq.true&limit=1', { headers: { Prefer: 'count=exact' } });
const cntHeader = cntRes.headers.get('content-range') || '';
const publicActive = Number(cntHeader.split('/')[1]);
if (!cntRes.ok || !Number.isFinite(publicActive)) {
  console.error(`Počet veřejných položek se nepodařilo zjistit: HTTP ${cntRes.status}`);
} else if (Number.isFinite(limit) && limit > publicActive) {
  const need = limit - publicActive;
  const qRes = await rest(`roadmap_items?select=id,title_cs&status=neq.done&is_public=eq.false&auto_sync=eq.true&order=sort_order.asc,created_at.asc&limit=${need}`);
  if (!qRes.ok) {
    console.error(`Načtení zásobníku selhalo: HTTP ${qRes.status} ${(await qRes.text()).slice(0, 160)}`);
  } else {
    const queue = await qRes.json();
    if (queue.length && !DRY) {
      const ids = queue.map((x) => x.id).join(',');
      const res = await rest(`roadmap_items?id=in.(${ids})`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ is_public: true }) });
      if (res.ok) revealed = queue.length;
      else console.error(`Odkrytí zásobníku selhalo: HTTP ${res.status} ${(await res.text()).slice(0, 160)}`);
    } else {
      revealed = queue.length;
    }
  }
}

console.log(`Roadmapa${DRY ? ' (dry-run)' : ''}: zkontrolováno ${items.length}, aktualizováno ${updated}, přesunuto do changelogu ${done}, nově odkryto ze zásobníku ${revealed}.`);
