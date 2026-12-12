#!/usr/bin/env node
/**
 * DEV-018: Sandbox seeding – realistická data ze života Studentského spolku Pupen na FAPPZ ČZU.
 *
 *   node scripts/seed-sandbox.mjs            # vygeneruje plakáty do public/seed/ a naplní sandbox DB
 *   node scripts/seed-sandbox.mjs --dry-run  # jen ukáže, co by se vložilo (DB se nedotkne)
 *   node scripts/seed-sandbox.mjs --assets-only
 *
 * Bezpečnost:
 *  - běží VÝHRADNĚ na sandboxu: NEXT_PUBLIC_SITE_URL musí mít host *sandbox* a Supabase URL
 *    musí být sandbox nebo localhost; produkce (pupen.org / www.pupen.org) = okamžitý konec s chybou,
 *  - je idempotentní: každý záznam má deterministické UUID (hash z klíče „pupen-seed:…“) a vkládá se
 *    přes upsert s ignoreDuplicates – opakované spuštění nic nezdvojí ani nepřepíše ruční úpravy,
 *  - nic nemaže a nesahá na tabulky profiles / auth.users ani na role (účty adminů zůstávají beze změny).
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ARGS = new Set(process.argv.slice(2));
const DRY = ARGS.has('--dry-run');
const ASSETS_ONLY = ARGS.has('--assets-only');
const FORCE_ASSETS = ARGS.has('--force-assets');
const SEED_DIR = path.join(ROOT, 'public', 'seed');

// ---------------------------------------------------------------------------
// 1) Prostředí a tvrdá pojistka proti produkci

function loadEnvFile(file) {
  const out = {};
  if (!existsSync(file)) return out;
  for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[m[1]] = v; // pozdější řádek přebíjí dřívější (stejně jako dotenv v Next.js)
  }
  return out;
}

const fileEnv = { ...loadEnvFile(path.join(ROOT, '.env')), ...loadEnvFile(path.join(ROOT, '.env.local')) };
const env = (k) => String(process.env[k] ?? fileEnv[k] ?? '').trim();

function fail(msg) {
  console.error(`\n[seed-sandbox] STOP: ${msg}\n`);
  process.exit(1);
}

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

const PROD_HOSTS = new Set(['pupen.org', 'www.pupen.org', 'api.pupen.org']);
const siteUrl = env('NEXT_PUBLIC_SITE_URL');
const siteHost = hostOf(siteUrl);
const supabaseUrl = env('NEXT_PUBLIC_SUPABASE_URL') || env('SUPABASE_URL');
const supabaseHost = hostOf(supabaseUrl);
const isLocal = (h) => h === 'localhost' || h === '127.0.0.1' || h.endsWith('.local');

if (!siteHost) fail('NEXT_PUBLIC_SITE_URL není nastavené – nelze ověřit, že jde o sandbox.');
if (PROD_HOSTS.has(siteHost)) fail(`NEXT_PUBLIC_SITE_URL ukazuje na produkci (${siteHost}). Seed smí běžet jen na sandboxu.`);
if (!siteHost.includes('sandbox') && !isLocal(siteHost)) fail(`NEXT_PUBLIC_SITE_URL (${siteHost}) není sandbox ani localhost.`);
if (/^(1|true|production)$/i.test(env('PUPEN_PRODUCTION')) || env('APP_ENV') === 'production') fail('Prostředí je označené jako produkční (APP_ENV/PUPEN_PRODUCTION).');
if (!ASSETS_ONLY) {
  if (!supabaseHost) fail('NEXT_PUBLIC_SUPABASE_URL není nastavené.');
  if (PROD_HOSTS.has(supabaseHost) || (!supabaseHost.includes('sandbox') && !isLocal(supabaseHost))) {
    fail(`Supabase URL (${supabaseHost}) nevypadá jako sandbox. Seed se nespustí.`);
  }
  if (!env('SUPABASE_SERVICE_ROLE_KEY')) fail('Chybí SUPABASE_SERVICE_ROLE_KEY.');
}
console.log(`[seed-sandbox] Prostředí OK: web ${siteHost}${ASSETS_ONLY ? '' : `, Supabase ${supabaseHost}`}${DRY ? ' (dry-run)' : ''}`);

// ---------------------------------------------------------------------------
// 2) Pomůcky

/** Deterministické UUID (formát v5) z klíče – základ idempotence. */
function seedId(key) {
  const h = createHash('sha1').update(`pupen-seed:${key}`).digest();
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString('hex');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

const DAY = 86_400_000;
const now = new Date();
/** Datum za N dní v daný čas (Praha ~ UTC+1 v zimě; pro sandbox stačí). */
function at(daysFromNow, hh = 19, mm = 0) {
  const d = new Date(now.getTime() + daysFromNow * DAY);
  d.setUTCHours(hh - 1, mm, 0, 0);
  return d.toISOString();
}
/** Nejbližší budoucí 2. pátek v říjnu (podzimní výjezd). */
function nextAutumnTrip() {
  for (const y of [now.getUTCFullYear(), now.getUTCFullYear() + 1]) {
    const d = new Date(Date.UTC(y, 9, 1, 15, 0, 0));
    while (d.getUTCDay() !== 5) d.setUTCDate(d.getUTCDate() + 1);
    d.setUTCDate(d.getUTCDate() + 7);
    if (d > now) return d;
  }
  return new Date(now.getTime() + 60 * DAY);
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// ---------------------------------------------------------------------------
// 3) Lokální plakáty a fotky (SVG zdroj + PNG kvůli next/image)

const FONT = "DejaVu Sans, Noto Sans, Arial, sans-serif";

function posterSvg({ w = 1600, h = 900, from, to, accent, kicker, title, subtitle, footer, motif = 'circles' }) {
  const motifs = {
    circles: `<circle cx="${w * 0.82}" cy="${h * 0.22}" r="${h * 0.34}" fill="${accent}" opacity="0.22"/><circle cx="${w * 0.92}" cy="${h * 0.78}" r="${h * 0.2}" fill="#ffffff" opacity="0.08"/>`,
    notes: Array.from({ length: 9 }, (_, i) => `<g transform="translate(${w * 0.62 + (i % 3) * 170} ${h * 0.18 + Math.floor(i / 3) * 190}) rotate(${(i * 23) % 40 - 20})" opacity="${0.18 + (i % 3) * 0.1}"><ellipse cx="0" cy="60" rx="34" ry="24" fill="${accent}"/><rect x="28" y="-40" width="10" height="100" fill="${accent}"/><path d="M38 -40 q50 20 40 60" stroke="${accent}" stroke-width="10" fill="none"/></g>`).join(''),
    mountains: `<path d="M0 ${h} L${w * 0.35} ${h * 0.45} L${w * 0.55} ${h * 0.7} L${w * 0.75} ${h * 0.35} L${w} ${h * 0.62} L${w} ${h} Z" fill="#000" opacity="0.22"/><path d="M${w * 0.75} ${h * 0.35} l-70 90 h140 z" fill="#fff" opacity="0.35"/><circle cx="${w * 0.9}" cy="${h * 0.16}" r="70" fill="${accent}" opacity="0.6"/>`,
    books: Array.from({ length: 6 }, (_, i) => `<rect x="${w * 0.6 + i * 95}" y="${h * 0.3 + (i % 2) * 40}" width="78" height="${h * 0.5 - (i % 2) * 40}" rx="8" fill="${i % 2 ? accent : '#ffffff'}" opacity="${i % 2 ? 0.55 : 0.18}"/>`).join(''),
    fire: Array.from({ length: 5 }, (_, i) => `<path d="M${w * 0.62 + i * 120} ${h * 0.85} q-60 -120 10 -${220 + (i % 3) * 60} q20 90 60 110 q30 -60 10 -120 q90 110 30 230 z" fill="${i % 2 ? accent : '#fde68a'}" opacity="${0.35 + (i % 2) * 0.2}"/>`).join(''),
    photo: `<circle cx="${w * 0.78}" cy="${h * 0.4}" r="${h * 0.22}" fill="${accent}" opacity="0.35"/><rect x="${w * 0.05}" y="${h * 0.72}" width="${w * 0.9}" height="${h * 0.2}" rx="24" fill="#000" opacity="0.18"/>`,
  };
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs>
  <rect width="${w}" height="${h}" fill="url(#g)"/>
  ${motifs[motif] || motifs.circles}
  <g font-family="${FONT}" fill="#ffffff">
    <text x="${w * 0.06}" y="${h * 0.2}" font-size="${Math.round(h * 0.04)}" font-weight="700" letter-spacing="6" opacity="0.85">${esc(kicker.toUpperCase())}</text>
    <text x="${w * 0.06}" y="${h * 0.45}" font-size="${Math.round(h * 0.11)}" font-weight="700">${esc(title[0])}</text>
    ${title[1] ? `<text x="${w * 0.06}" y="${h * 0.58}" font-size="${Math.round(h * 0.11)}" font-weight="700">${esc(title[1])}</text>` : ''}
    <text x="${w * 0.06}" y="${h * (title[1] ? 0.7 : 0.6)}" font-size="${Math.round(h * 0.045)}" opacity="0.9">${esc(subtitle)}</text>
    <text x="${w * 0.06}" y="${h * 0.9}" font-size="${Math.round(h * 0.035)}" font-weight="700" opacity="0.8">${esc(footer)}</text>
  </g>
</svg>`;
}

function squareSvg({ from, to, label, sub, shape }) {
  const shapes = {
    hoodie: `<path d="M300 190 Q400 140 500 190 L620 260 L665 600 L592 612 L568 380 V700 H232 V380 L208 612 L135 600 L180 260 Z" fill="#14532d"/><path d="M318 192 Q400 310 482 192" stroke="#86efac" stroke-width="14" fill="none"/><rect x="300" y="560" width="200" height="80" rx="22" fill="#166534"/><text x="400" y="470" text-anchor="middle" font-family="${FONT}" font-size="64" font-weight="700" fill="#bbf7d0">PUPEN</text>`,
    bag: `<rect x="230" y="300" width="340" height="380" rx="18" fill="#f5f5f4"/><path d="M310 300 q0 -150 90 -150 q90 0 90 150" stroke="#f5f5f4" stroke-width="22" fill="none"/><text x="400" y="510" text-anchor="middle" font-family="${FONT}" font-size="52" font-weight="700" fill="#166534">FAPPZ</text><text x="400" y="570" text-anchor="middle" font-family="${FONT}" font-size="30" fill="#166534">Pupen · ČZU</text>`,
    badge: `<circle cx="400" cy="400" r="230" fill="#facc15"/><circle cx="400" cy="400" r="190" fill="#166534"/><text x="400" y="390" text-anchor="middle" font-family="${FONT}" font-size="72" font-weight="700" fill="#fefce8">PUPEN</text><text x="400" y="460" text-anchor="middle" font-family="${FONT}" font-size="34" fill="#fde68a">od roku 2009</text>`,
    logo: `<rect x="140" y="300" width="520" height="200" rx="40" fill="#ffffff" opacity="0.95"/><text x="400" y="420" text-anchor="middle" font-family="${FONT}" font-size="56" font-weight="700" fill="${to}">${esc(label)}</text>`,
  };
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800" viewBox="0 0 800 800">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs>
  <rect width="800" height="800" fill="url(#g)"/>
  ${shapes[shape]}
  ${shape === 'logo' ? '' : `<text x="400" y="760" text-anchor="middle" font-family="${FONT}" font-size="34" font-weight="700" fill="#ffffff" opacity="0.9">${esc(label)}${sub ? ` · ${esc(sub)}` : ''}</text>`}
</svg>`;
}

const ASSETS = {
  'akce-karaoke': posterSvg({ from: '#4c1d95', to: '#db2777', accent: '#f9a8d4', kicker: 'Pupen uvádí · vstup zdarma', title: ['Karaoke Night', 'v Klubu B'], subtitle: 'Mikrofon, playlist z 90. let a nejlepší publikum na Suchdole', footer: 'Klub B · koleje ČZU · start 20:00', motif: 'notes' }),
  'akce-vyjezd': posterSvg({ from: '#14532d', to: '#b45309', accent: '#fbbf24', kicker: 'Výjezd pro studenty FAPPZ', title: ['Podzimní', 'výjezd FAPPZ'], subtitle: 'Víkend v Krkonoších: túra, exkurze na farmu a táborák', footer: 'Kapacita 40 míst · QR platba · pořadník', motif: 'mountains' }),
  'akce-zkouskove': posterSvg({ from: '#0f172a', to: '#1d4ed8', accent: '#60a5fa', kicker: 'Online přednáška', title: ['Jak přežít', 'zkouškové'], subtitle: 'Plánování, techniky učení a jak na termíny v UIS', footer: 'MS Teams · 18:00 · zdarma', motif: 'books' }),
  'akce-ohnivy-start': posterSvg({ from: '#7c2d12', to: '#ea580c', accent: '#fde047', kicker: 'Archiv · proběhlo', title: ['Ohnivý start', 'semestru'], subtitle: 'Ohňová show, DJ a grilování před menzou', footer: 'Kampus ČZU Suchdol', motif: 'fire' }),
  'clanek-vyjezd': posterSvg({ from: '#166534', to: '#0f766e', accent: '#99f6e4', kicker: 'Novinky', title: ['Přihlášky na výjezd', 'jsou otevřené'], subtitle: 'Členové mají zvýhodněnou cenu', footer: 'Studentský spolek Pupen', motif: 'mountains' }),
  'clanek-karticka': posterSvg({ from: '#1c1917', to: '#166534', accent: '#4ade80', kicker: 'Oznámení', title: ['Digitální', 'členská kartička'], subtitle: 'Nově v Apple a Google Wallet', footer: 'pupen.org/clen', motif: 'circles' }),
  'clanek-reportaz': posterSvg({ from: '#7c2d12', to: '#c2410c', accent: '#fdba74', kicker: 'Reportáž', title: ['Jak jsme zapálili', 'začátek semestru'], subtitle: 'Přes 300 studentů a jedna ohňová show', footer: 'Fotogalerie uvnitř', motif: 'fire' }),
  'galerie-1': posterSvg({ w: 1600, h: 1067, from: '#9a3412', to: '#f97316', accent: '#fde047', kicker: 'Ohnivý start semestru', title: ['Ohňová show'], subtitle: 'Ohňoví žongléři před menzou', footer: 'Foto: PR tým Pupen', motif: 'fire' }),
  'galerie-2': posterSvg({ w: 1600, h: 1067, from: '#1e3a8a', to: '#7c3aed', accent: '#c4b5fd', kicker: 'Ohnivý start semestru', title: ['DJ stage'], subtitle: 'Hraje DJ Kořen, parket plný do půlnoci', footer: 'Foto: PR tým Pupen', motif: 'notes' }),
  'galerie-3': posterSvg({ w: 1600, h: 1067, from: '#14532d', to: '#65a30d', accent: '#d9f99d', kicker: 'Ohnivý start semestru', title: ['Gril & stánky'], subtitle: 'Klobásy z Farmy Pod Kamýkem', footer: 'Foto: PR tým Pupen', motif: 'photo' }),
  'galerie-4': posterSvg({ w: 1600, h: 1067, from: '#0f172a', to: '#be123c', accent: '#fda4af', kicker: 'Ohnivý start semestru', title: ['Společná fotka'], subtitle: 'Prváci, starší ročníky a výbor Pupenu', footer: 'Foto: PR tým Pupen', motif: 'circles' }),
  'merch-mikina': squareSvg({ from: '#bbf7d0', to: '#16a34a', label: 'Mikina Pupen', sub: 'unisex', shape: 'hoodie' }),
  'merch-taska': squareSvg({ from: '#166534', to: '#052e16', label: 'Plátěná taška', sub: 'bavlna', shape: 'bag' }),
  'merch-placka': squareSvg({ from: '#fef9c3', to: '#ca8a04', label: 'Placka 44 mm', sub: '', shape: 'badge' }),
  'partner-farma': squareSvg({ from: '#365314', to: '#3f6212', label: 'Farma Pod Kamýkem', shape: 'logo' }),
  'partner-kavarna': squareSvg({ from: '#78350f', to: '#92400e', label: 'Kavárna Kampus', shape: 'logo' }),
  'partner-agro': squareSvg({ from: '#0c4a6e', to: '#075985', label: 'AgroTech Suchdol', shape: 'logo' }),
};

async function ensureAssets() {
  mkdirSync(SEED_DIR, { recursive: true });
  let sharp = null;
  try {
    sharp = (await import('sharp')).default;
  } catch {
    console.warn('[seed-sandbox] sharp není k dispozici – vytvořím jen SVG.');
  }
  let created = 0;
  for (const [name, svg] of Object.entries(ASSETS)) {
    const svgPath = path.join(SEED_DIR, `${name}.svg`);
    const pngPath = path.join(SEED_DIR, `${name}.png`);
    if (FORCE_ASSETS || !existsSync(svgPath)) {
      writeFileSync(svgPath, svg);
      created++;
    }
    if (sharp && (FORCE_ASSETS || !existsSync(pngPath))) {
      await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toFile(pngPath);
      created++;
    }
  }
  console.log(`[seed-sandbox] Plakáty a obrázky v public/seed/: ${created ? `vytvořeno ${created} souborů` : 'beze změny'}.`);
  return !!sharp;
}

// ---------------------------------------------------------------------------
// 4) Data

function buildData(img) {
  const trip = nextAutumnTrip();
  const tripIso = trip.toISOString();
  const tripEnd = new Date(trip.getTime() + 2 * DAY + 3 * 3_600_000).toISOString();
  const pub = at(-14, 9);

  const events = [
    {
      id: seedId('event:karaoke'),
      title: 'Karaoke Night v Klubu B',
      title_en: 'Karaoke Night at Klub B',
      category: 'Zábava',
      date: at(9, 20),
      end_date: at(10, 1),
      time: '20:00',
      location: 'Klub B, koleje ČZU, Kamýcká, Praha – Suchdol',
      location_en: 'Klub B, CZU dormitories, Kamýcká, Prague – Suchdol',
      image_url: img('akce-karaoke'),
      capacity: 80,
      description: 'Večer plný hitů, duetů a potlesku. Vstup zdarma, registrace pomůže s kapacitou.',
      description_en: 'An evening of hits, duets and applause. Free entry; registering helps us plan capacity.',
      description_html: '<p>Zahřej hlasivky! Pupen zve na <strong>Karaoke Night v Klubu B</strong>. Připravíme playlist od Olympicu po Dua Lipu, dvě mikrofony a soutěž o nejlepší duet – vítězové získají mikinu Pupen.</p><ul><li>Vstup zdarma, kapacita 80 lidí</li><li>Bar s nealkem i čepovaným pivem</li><li>Registrace přes web, na místě ukážeš QR vstupenku</li></ul>',
      description_html_en: '<p>Warm up your voice! Pupen invites you to <strong>Karaoke Night at Klub B</strong>: a playlist from Czech classics to Dua Lipa, two microphones and a best-duet contest – winners get a Pupen hoodie.</p><ul><li>Free entry, capacity 80</li><li>Bar with soft drinks and draught beer</li><li>Register online and show your QR ticket at the door</li></ul>',
      published_at: pub,
      is_member_only: false,
      lifecycle_status: 'open',
      public_price_czk: 0,
      member_price_czk: 0,
      self_cancel_enabled: true,
      cancel_deadline_hours: 2,
      reminders_enabled: true,
    },
    {
      id: seedId('event:vyjezd'),
      title: 'Podzimní výjezd FAPPZ',
      title_en: 'FAPPZ Autumn Trip',
      category: 'Výlet',
      date: tripIso,
      end_date: tripEnd,
      time: '16:00',
      location: 'Horská chata, Pec pod Sněžkou (odjezd od Kruhové haly ČZU)',
      location_en: 'Mountain chalet, Pec pod Sněžkou (departure from the CZU Round Hall)',
      image_url: img('akce-vyjezd'),
      capacity: 40,
      member_capacity: 30,
      public_capacity: 10,
      member_price_czk: 1190,
      public_price_czk: 1490,
      description: 'Víkendový výjezd do Krkonoš: túra na Sněžku, exkurze na horskou farmu, večerní táborák. Cena zahrnuje dopravu, ubytování a polopenzi.',
      description_en: 'A weekend in the Krkonoše mountains: a hike to Sněžka, a mountain farm visit and an evening campfire. Price includes transport, accommodation and half board.',
      description_html: '<p>Tradiční <strong>Podzimní výjezd FAPPZ</strong> míří do Krkonoš. V pátek odjíždíme autobusem od Kruhové haly, v sobotu vyrazíme na Sněžku a navštívíme horskou farmu s chovem skotu, v neděli odpoledne jsme zpět na Suchdole.</p><ul><li>Cena: 1 190 Kč pro členy, 1 490 Kč ostatní (doprava, 2 noci, polopenze)</li><li>Platba QR kódem do 5 dnů od registrace, jinak se místo uvolní</li><li>Při vyprodání se zapiš do pořadníku – volné místo ti nabídneme e-mailem</li></ul>',
      description_html_en: '<p>Our traditional <strong>FAPPZ Autumn Trip</strong> heads to the Krkonoše mountains. We leave by bus from the Round Hall on Friday, hike to Sněžka and visit a mountain cattle farm on Saturday, and return to Suchdol on Sunday afternoon.</p><ul><li>Price: CZK 1,190 for members, CZK 1,490 others (transport, 2 nights, half board)</li><li>Pay by QR code within 5 days of registering or the spot is released</li><li>If sold out, join the waitlist – we will e-mail you when a spot opens</li></ul>',
      published_at: pub,
      is_member_only: false,
      lifecycle_status: 'open',
      ticket_sale_end: new Date(trip.getTime() - 3 * DAY).toISOString(),
      payment_due_days: 5,
      waitlist_auto_enabled: true,
      waitlist_offer_hours: 24,
      self_cancel_enabled: true,
      cancel_deadline_hours: 168,
      self_transfer_enabled: true,
      reminders_enabled: true,
      min_age: 18,
    },
    {
      id: seedId('event:zkouskove'),
      title: 'Jak přežít zkouškové',
      title_en: 'How to Survive the Exam Period',
      category: 'Vzdělávání',
      date: at(5, 18),
      end_date: at(5, 19, 30),
      time: '18:00',
      location: 'Online – MS Teams (odkaz přijde po registraci)',
      location_en: 'Online – MS Teams (link sent after registration)',
      image_url: img('akce-zkouskove'),
      capacity: 300,
      description: 'Online přednáška o plánování zkouškového, technikách učení a zápisu termínů v UIS. Přednáší studijní poradkyně FAPPZ a zkušení studenti.',
      description_en: 'An online talk on planning the exam period, study techniques and booking exam dates in UIS, by the FAPPZ study advisor and senior students.',
      description_html: '<p>Zkouškové se blíží a ty nevíš, kde začít? Na online přednášce probereme:</p><ul><li>jak si rozvrhnout učení na 5 týdnů a nezbláznit se,</li><li>techniky aktivního opakování a práci s otázkami ze starších let,</li><li>zápis a odhlášení termínů v UIS a co dělat při neúspěchu,</li><li>kde na ČZU najít psychologickou poradnu.</li></ul><p>Odkaz do MS Teams pošleme e-mailem po registraci. Záznam bude dostupný členům.</p>',
      description_html_en: '<p>Exams are coming and you do not know where to start? In this online talk we cover:</p><ul><li>planning five weeks of study without burning out,</li><li>active recall and working with past exam questions,</li><li>booking and cancelling exam dates in UIS and what to do if you fail,</li><li>where to find psychological counselling at CZU.</li></ul><p>We will e-mail the MS Teams link after registration. A recording will be available to members.</p>',
      published_at: pub,
      is_member_only: false,
      lifecycle_status: 'open',
      public_price_czk: 0,
      member_price_czk: 0,
    },
    {
      id: seedId('event:ohnivy-start'),
      title: 'Ohnivý start semestru',
      title_en: 'Fiery Start of the Semester',
      category: 'Párty',
      date: at(-80, 18),
      end_date: at(-79, 0),
      time: '18:00',
      location: 'Prostranství před menzou ČZU, Praha – Suchdol',
      location_en: 'Square in front of the CZU canteen, Prague – Suchdol',
      image_url: img('akce-ohnivy-start'),
      capacity: 400,
      description: 'Zahajovací party semestru s ohňovou show, DJ a grilováním. Fotky najdeš v galerii.',
      description_en: 'Semester opening party with a fire show, DJ and barbecue. Photos are in the gallery.',
      description_html: '<p>Semestr jsme odstartovali ve velkém: ohňová show, DJ Kořen a gril s klobásami z Farmy Pod Kamýkem. Děkujeme všem 312 účastníkům!</p>',
      description_html_en: '<p>We kicked off the semester in style: a fire show, DJ Kořen and a barbecue with sausages from Farma Pod Kamýkem. Thanks to all 312 attendees!</p>',
      gallery_url: '/cs/galerie',
      published_at: at(-110, 9),
      is_member_only: false,
      lifecycle_status: 'ended',
      public_price_czk: 0,
      member_price_czk: 0,
    },
  ];

  const priceRules = [
    { id: seedId('price:karaoke:free'), event_id: events[0].id, sort_order: 0, label: 'Vstup zdarma', label_en: 'Free entry', amount_czk: 0, is_active: true, ticket_type: 'free' },
    { id: seedId('price:zkouskove:free'), event_id: events[2].id, sort_order: 0, label: 'Zdarma', label_en: 'Free', amount_czk: 0, is_active: true, ticket_type: 'free' },
    { id: seedId('price:vyjezd:member'), event_id: events[1].id, sort_order: 0, label: 'Člen Pupenu', label_en: 'Pupen member', amount_czk: 1190, is_active: true, ticket_type: 'member' },
    { id: seedId('price:vyjezd:standard'), event_id: events[1].id, sort_order: 1, label: 'Ostatní studenti', label_en: 'Other students', amount_czk: 1490, is_active: true, ticket_type: 'standard' },
  ];

  const posts = [
    {
      id: seedId('post:vyjezd'),
      slug: 'prihlasky-na-podzimni-vyjezd-fappz',
      title: 'Přihlášky na Podzimní výjezd FAPPZ jsou otevřené',
      title_en: 'Registration for the FAPPZ Autumn Trip is open',
      excerpt: 'Víkend v Krkonoších pro 40 studentů. Členové mají zvýhodněnou cenu, platí se QR kódem.',
      excerpt_en: 'A weekend in the Krkonoše mountains for 40 students. Members get a discount; pay by QR code.',
      content_html: '<p>Otevřeli jsme registraci na <strong>Podzimní výjezd FAPPZ</strong>. Čeká nás túra na Sněžku, exkurze na horskou farmu a táborák. Kapacita je 40 míst, z toho 30 pro členy spolku.</p><p>Po registraci dostaneš QR kód k platbě – místo je potvrzené, jakmile platba dorazí (do 5 dnů). Pokud bude vyprodáno, zapiš se do pořadníku, uvolněná místa nabízíme automaticky.</p>',
      content_html_en: '<p>Registration for the <strong>FAPPZ Autumn Trip</strong> is open. Expect a hike to Sněžka, a mountain farm visit and a campfire. There are 40 places, 30 of them reserved for members.</p><p>After registering you receive a QR code for payment – your place is confirmed once payment arrives (within 5 days). If it sells out, join the waitlist; released places are offered automatically.</p>',
      image_url: img('clanek-vyjezd'),
      category: 'Oznámení',
      tags: ['výjezd', 'FAPPZ', 'akce'],
      status: 'published',
      published_at: at(-3, 10),
    },
    {
      id: seedId('post:karticka'),
      slug: 'digitalni-clenska-karticka-v-penezence',
      title: 'Členskou kartičku máš nově v mobilní peněžence',
      title_en: 'Your membership card is now in your phone wallet',
      excerpt: 'Kartičku i vstupenky si uložíš do Apple Wallet nebo Google Wallet a slevy u partnerů uplatníš jedním pohybem.',
      excerpt_en: 'Save your card and tickets to Apple Wallet or Google Wallet and claim partner discounts in one tap.',
      content_html: '<p>V členské sekci najdeš u kartičky tlačítka <em>Přidat do Apple Wallet</em> a <em>Uložit do Google Wallet</em>. Kartička se sama aktualizuje při prodloužení členství a funguje i offline.</p><p>Slevu v Kavárně Kampus nebo na Farmě Pod Kamýkem uplatníš ukázáním kartičky na displeji.</p>',
      content_html_en: '<p>In the member area your card now has <em>Add to Apple Wallet</em> and <em>Save to Google Wallet</em> buttons. The card updates itself when you renew and works offline.</p><p>Show it on your screen to get a discount at Kavárna Kampus or Farma Pod Kamýkem.</p>',
      image_url: img('clanek-karticka'),
      category: 'Zprávy',
      tags: ['členství', 'kartička'],
      status: 'published',
      published_at: at(-9, 12),
    },
    {
      id: seedId('post:reportaz'),
      slug: 'reportaz-ohnivy-start-semestru',
      title: 'Reportáž: Ohnivý start semestru přilákal přes 300 studentů',
      title_en: 'Report: Over 300 students joined the Fiery Start of the Semester',
      excerpt: 'Ohňová show, DJ a grilování před menzou. Podívej se na fotky a přidej se příště.',
      excerpt_en: 'A fire show, DJ and barbecue in front of the canteen. See the photos and join us next time.',
      content_html: '<p>Zahajovací akce semestru se povedla: 312 registrovaných, dvě ohňové show a fronta na gril, která nekončila. Děkujeme Farmě Pod Kamýkem za klobásy a všem dobrovolníkům za pomoc se stavbou.</p><p>Fotky najdeš ve <a href="/cs/galerie">fotogalerii</a>. Další velkou akcí bude Karaoke Night v Klubu B.</p>',
      content_html_en: '<p>The semester opening was a success: 312 registrations, two fire shows and a never-ending barbecue queue. Thanks to Farma Pod Kamýkem for the sausages and to all volunteers who helped set up.</p><p>See the <a href="/en/galerie">photo gallery</a>. Our next big event is Karaoke Night at Klub B.</p>',
      image_url: img('clanek-reportaz'),
      category: 'Reportáž',
      tags: ['reportáž', 'párty'],
      status: 'published',
      published_at: at(-78, 9),
    },
  ];

  const albumId = seedId('album:ohnivy-start');
  const album = { id: albumId, title: 'Ohnivý start semestru', description: 'Fotky ze zahajovací party semestru před menzou ČZU.', year: new Date(events[3].date).getUTCFullYear(), cover_image_url: img('galerie-1'), is_public: true };
  const photos = [1, 2, 3, 4].map((n, i) => ({
    id: seedId(`photo:ohnivy-start:${n}`),
    album_id: albumId,
    image_url: img(`galerie-${n}`),
    caption: ['Ohňová show před menzou', 'DJ stage a plný parket', 'Gril s klobásami z Farmy Pod Kamýkem', 'Společná fotka prváků a výboru'][i],
    sort_order: i,
  }));

  const faqs = [
    ['membership', 'Jak se stanu členem Pupenu?', 'Vyplň online přihlášku na webu v sekci Přihláška a podepiš ji. Výbor ji schválí obvykle do týdne a pošle ti přístup do členské sekce.', 'How do I become a Pupen member?', 'Fill in the online application under Join and sign it. The board usually approves it within a week and sends you access to the member area.'],
    ['membership', 'Kolik stojí členství a co za to mám?', 'Aktuální výši ročního příspěvku a QR kód k platbě najdeš po přihlášení v záložce Členský příspěvek. Za členství získáš levnější vstupné a výjezdy, slevy u partnerů, digitální kartičku a hlasovací právo na valné hromadě.', 'How much is membership and what do I get?', 'You will find the current annual fee and a QR payment code in the Membership fee tab after signing in. Membership gives you cheaper tickets and trips, partner discounts, a digital card and a vote at the general assembly.'],
    ['membership', 'Musím studovat na FAPPZ?', 'Nemusíš. Pupen vznikl na FAPPZ, ale vítáme studenty všech fakult ČZU i absolventy.', 'Do I have to study at FAPPZ?', 'No. Pupen started at FAPPZ, but students of all CZU faculties and alumni are welcome.'],
    ['events', 'Jak se registruji na akci?', 'Otevři akci v kalendáři, klikni na Registrovat a vyplň jméno a e-mail. Potvrzení s QR vstupenkou ti přijde e-mailem a najdeš ho i v sekci Moje akce.', 'How do I register for an event?', 'Open the event in the calendar, click Register and enter your name and e-mail. The confirmation with your QR ticket arrives by e-mail and also appears under My events.'],
    ['tickets', 'Jak zaplatím placenou akci?', 'Po registraci se zobrazí QR kód pro platbu z bankovní aplikace s předvyplněným variabilním symbolem. Místo je potvrzené po připsání platby, obvykle do druhého pracovního dne.', 'How do I pay for a paid event?', 'After registering you see a QR code for your banking app with the payment reference filled in. Your place is confirmed once the payment arrives, usually by the next working day.'],
    ['tickets', 'Akce je vyprodaná. Mám šanci?', 'Ano – zapiš se do pořadníku. Když někdo zruší registraci, nabídneme ti místo e-mailem a máš 24 hodin na potvrzení.', 'The event is sold out. Do I still have a chance?', 'Yes – join the waitlist. If someone cancels, we e-mail you an offer and you have 24 hours to confirm.'],
    ['tickets', 'Můžu vstupenku zrušit nebo předat kamarádovi?', 'U akcí, které to umožňují, vstupenku zrušíš nebo předáš přes odkaz Spravovat registraci v potvrzovacím e-mailu do uvedeného termínu. Vstupné u zrušených placených akcí vracíme podle storno podmínek akce.', 'Can I cancel my ticket or pass it to a friend?', 'For events that allow it, cancel or transfer your ticket via the Manage registration link in your confirmation e-mail before the stated deadline. Refunds for paid events follow the event’s cancellation terms.'],
    ['fappz', 'Kde vás na FAPPZ najdu?', 'Výbor sídlí v areálu ČZU, Kamýcká 129, Praha – Suchdol. Nejčastěji nás potkáš na akcích, u stánku na Kruhové hale nebo nám napiš přes kontaktní formulář.', 'Where can I find you at FAPPZ?', 'The board is based on the CZU campus, Kamýcká 129, Prague – Suchdol. You will most often meet us at events or at our stand in the Round Hall, or write to us via the contact form.'],
  ].map(([category, q, a, qe, ae], i) => ({ id: seedId(`faq:${i}`), category, question: q, answer: a, question_en: qe, answer_en: ae, sort_order: 100 + i, is_public: true }));

  const partners = [
    { id: seedId('partner:farma'), name: 'Farma Pod Kamýkem', url: null, link_url: null, logo_url: img('partner-farma'), description: 'Rodinná farma ze Suchdola dodává na naše akce místní uzeniny a mléčné výrobky; členové mají 10% slevu ve farmářské prodejně.', tier: 'main', is_public: true, sort_order: 10 },
    { id: seedId('partner:kavarna'), name: 'Kavárna Kampus', url: null, link_url: null, logo_url: img('partner-kavarna'), description: 'Kavárna v areálu ČZU – na členskou kartičku káva za 39 Kč a prostor pro naše přednášky.', tier: 'partner', is_public: true, sort_order: 20 },
    { id: seedId('partner:agro'), name: 'AgroTech Suchdol', url: null, link_url: null, logo_url: img('partner-agro'), description: 'Firma zaměřená na precizní zemědělství, která podporuje exkurze a nabízí stáže studentům FAPPZ.', tier: 'partner', is_public: true, sort_order: 30 },
  ];

  const merch = [
    { id: seedId('merch:mikina'), name_cs: 'Mikina Pupen', name_en: 'Pupen hoodie', description_cs: 'Unisex mikina s kapucí, 80 % bavlna, výšivka loga Pupen na hrudi. Lahvově zelená.', description_en: 'Unisex hoodie, 80% cotton, embroidered Pupen logo on the chest. Bottle green.', price_czk: 690, image_url: img('merch-mikina'), category: 'clothing', active: true, sort_order: 10 },
    { id: seedId('merch:taska'), name_cs: 'Plátěná taška FAPPZ', name_en: 'FAPPZ tote bag', description_cs: 'Pevná taška z biobavlny s potiskem FAPPZ · Pupen, unese učebnice i nákup z farmářských trhů.', description_en: 'Sturdy organic cotton tote with a FAPPZ · Pupen print, fits textbooks and farmers’ market shopping.', price_czk: 190, image_url: img('merch-taska'), category: 'accessories', active: true, sort_order: 20 },
    { id: seedId('merch:placka'), name_cs: 'Placka Pupen 44 mm', name_en: 'Pupen pin badge 44 mm', description_cs: 'Kovová placka s logem spolku. Hodí se na batoh i kšiltovku.', description_en: 'Metal pin badge with the association logo. Great on a backpack or cap.', price_czk: 39, image_url: img('merch-placka'), category: 'accessories', active: true, sort_order: 30 },
  ];
  const variants = [
    ...['S', 'M', 'L', 'XL'].map((size, i) => ({ id: seedId(`variant:mikina:${size}`), item_id: merch[0].id, size, color: 'zelená', stock_qty: [6, 12, 10, 5][i], active: true, sort_order: i })),
    { id: seedId('variant:taska'), item_id: merch[1].id, size: null, color: 'přírodní', stock_qty: 40, active: true, sort_order: 0 },
    { id: seedId('variant:placka'), item_id: merch[2].id, size: null, color: null, stock_qty: 150, active: true, sort_order: 0 },
  ];

  const inventory = [
    { id: seedId('inv:repro'), name: 'Bluetooth reprobox JBL PartyBox 310', category: 'tech', inventory_number: 'PUP-T-014', location: 'Sklad spolku, budova FAPPZ', total_qty: 2, status: 'ok', note: 'Včetně 2 bezdrátových mikrofonů – používá se na Karaoke Night.' },
    { id: seedId('inv:stan'), name: 'Skládací stan 3 × 3 m s logem Pupen', category: 'stand', inventory_number: 'PUP-S-003', location: 'Sklad spolku, budova FAPPZ', total_qty: 3, status: 'ok', note: 'Na stánky u Kruhové haly a venkovní akce. Zátěže v samostatném vaku.' },
    { id: seedId('inv:vapnice'), name: 'Výčepní zařízení a termoboxy', category: 'gastro', inventory_number: 'PUP-G-007', location: 'Sklad spolku, budova FAPPZ', total_qty: 1, status: 'damaged', note: 'Netěsní jedna hadice – před půjčením vyměnit (objednáno).' },
  ];

  const vote = {
    id: seedId('vote:per-rollam-vyjezd'),
    body: 'per_rollam',
    title: 'Schválení rozpočtu Podzimního výjezdu FAPPZ',
    title_en: 'Approval of the FAPPZ Autumn Trip budget',
    description: 'Výbor navrhuje schválit rozpočet výjezdu ve výši 52 000 Kč (doprava 18 000 Kč, ubytování 26 000 Kč, program 8 000 Kč) s dotací spolku 6 000 Kč na snížení ceny pro členy. Hlasuje se per rollam, tajně.',
    description_en: 'The board proposes approving the trip budget of CZK 52,000 (transport 18,000, accommodation 26,000, programme 8,000) with an association subsidy of CZK 6,000 to lower the member price. Secret per rollam vote.',
    options: [
      { key: 'yes', label: 'Pro', label_en: 'For' },
      { key: 'no', label: 'Proti', label_en: 'Against' },
      { key: 'abstain', label: 'Zdržel/a se', label_en: 'Abstain' },
    ],
    approval_option_key: 'yes',
    starts_at: at(-1, 9),
    ends_at: at(6, 23, 59),
    quorum_type: 'percent',
    quorum_value: 50,
    approval_threshold: 'simple_majority',
    eligible_scope: 'members',
    allow_proxy: false,
    status: 'published',
    published_at: at(-1, 9),
    is_secret: true,
    vote_type: 'single',
    max_choices: 1,
    allow_vote_change: false,
    discussion_enabled: true,
    attachments: [],
    created_by_email: 'seed@sandbox.pupen.org',
  };

  return [
    ['events', events],
    ['event_price_rules', priceRules],
    ['posts', posts],
    ['gallery_albums', [album]],
    ['gallery_photos', photos],
    ['faqs', faqs],
    ['partners', partners],
    ['merch_items', merch],
    ['merch_variants', variants],
    ['inventory_items', inventory],
    ['formal_votes', [vote]],
  ];
}

// ---------------------------------------------------------------------------
// 5) Běh

async function main() {
  const hasPng = await ensureAssets();
  if (ASSETS_ONLY) return;
  const img = (name) => `/seed/${name}.${hasPng ? 'png' : 'svg'}`;
  const plan = buildData(img);

  if (DRY) {
    for (const [table, rows] of plan) console.log(`  ${table.padEnd(18)} ${rows.length} × (${rows.map((r) => r.title || r.name || r.name_cs || r.question || r.label || r.size || r.caption || r.id).slice(0, 4).join(' | ')})`);
    return;
  }

  const { createClient } = await import('@supabase/supabase-js');
  const sb = createClient(supabaseUrl, env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });

  /** Vloží jeden řádek, pokud ještě neexistuje. Po řádcích, aby chybějící klíče dostaly DB defaulty (ne NULL). */
  async function insertIfMissing(table, row) {
    let data = { ...row };
    for (let attempt = 0; attempt < 5; attempt++) {
      // ignoreDuplicates → ON CONFLICT DO NOTHING: existující seed záznamy ani ruční úpravy se nepřepíšou.
      const res = await sb.from(table).upsert([data], { onConflict: 'id', ignoreDuplicates: true }).select('id');
      if (!res.error) return (res.data?.length || 0) > 0;
      // Volitelný sloupec, který ve starším schématu chybí → vynechat a zkusit znovu.
      const m = String(res.error.message || '').match(/'([a-z_]+)' column|column "?(?:[a-z_]+\.)?([a-z_]+)"? (?:of relation|does not exist)/i);
      const col = m?.[1] || m?.[2];
      if (!col || !(col in data)) throw new Error(`${table}: ${res.error.message}`);
      console.warn(`  ! ${table}: sloupec ${col} v DB chybí – vynechán.`);
      const { [col]: _drop, ...rest } = data;
      data = rest;
    }
    throw new Error(`${table}: příliš mnoho chybějících sloupců`);
  }

  let inserted = 0;
  let kept = 0;
  for (const [table, rows] of plan) {
    let n = 0;
    for (const row of rows) if (await insertIfMissing(table, row)) n++;
    inserted += n;
    kept += rows.length - n;
    console.log(`  ✓ ${table.padEnd(18)} nově ${n}, už existovalo ${rows.length - n}`);
  }
  console.log(`[seed-sandbox] Hotovo: vloženo ${inserted}, ponecháno beze změny ${kept}. Účty a role nebyly měněny, nic nebylo smazáno.`);
  console.log('[seed-sandbox] Tip: pro hlasování přidej oprávněné členy v adminu (Hlasování) – seed nesahá na uživatele.');
}

main().catch((e) => {
  console.error('[seed-sandbox] Chyba:', e instanceof Error ? e.message : e);
  process.exit(1);
});
