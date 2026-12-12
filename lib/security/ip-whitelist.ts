/**
 * IP whitelist pro sandbox. Výchozí stav VYPNUTO (env `SANDBOX_IP_WHITELIST_ENABLED=false`, DB `site_settings`).
 * Bez Node API – použitelné v proxy.ts i v route handlerech.
 *
 * Pořadí čtení klientské IP: CF-Connecting-IP → první IP v X-Forwarded-For → X-Real-IP.
 * Předpoklad: aplikace je dostupná jen přes reverzní proxy, která tyto hlavičky přepisuje
 * (Caddy ve výchozím stavu přepisuje X-Forwarded-For; přímý přístup na port aplikace musí být zavřený).
 */

import { describePragueMoment } from './ip-schedule';

export * from './ip-schedule';

const IPV4 = /^(\d{1,3})(\.\d{1,3}){3}$/;

export function normalizeIp(value: string | null | undefined): string | null {
  let v = String(value || '').trim();
  if (!v || v.length > 64) return null;
  const bracket = v.match(/^\[([^\]]+)\](?::\d+)?$/);
  if (bracket) v = bracket[1];
  else if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(v)) v = v.split(':')[0];
  if (v.toLowerCase().startsWith('::ffff:') && IPV4.test(v.slice(7))) v = v.slice(7);
  if (IPV4.test(v)) return v.split('.').every((p) => Number(p) <= 255) ? v : null;
  if (v.includes(':') && /^[0-9a-f:]+$/i.test(v)) return v.toLowerCase();
  return null;
}

export function getAccessClientIp(headers: Headers): string | null {
  const cf = normalizeIp(headers.get('cf-connecting-ip'));
  if (cf) return cf;
  const xff = String(headers.get('x-forwarded-for') || '').split(',')[0];
  const first = normalizeIp(xff);
  if (first) return first;
  return normalizeIp(headers.get('x-real-ip'));
}

export function isLoopbackIp(ip: string | null) {
  if (!ip) return false;
  return ip === '::1' || /^127\./.test(ip);
}

/** Přímé lokální volání (cron, interní fetch proxy) – bez proxy hlaviček a s lokálním hostem. */
export function isDirectLocalRequest(headers: Headers) {
  if (headers.get('cf-connecting-ip') || headers.get('x-forwarded-for') || headers.get('x-real-ip')) return false;
  const host = String(headers.get('host') || '').toLowerCase().replace(/:\d+$/, '');
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1';
}

function ipv4ToInt(ip: string) {
  return ip.split('.').reduce((acc, p) => (acc << 8) + Number(p), 0) >>> 0;
}

/** Položka seznamu: přesná IPv4/IPv6 adresa nebo IPv4 CIDR (např. 10.0.0.0/24). */
export function normalizeWhitelistEntry(raw: string): string | null {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return null;
  const m = s.match(/^([\d.]+)\/(\d{1,2})$/);
  if (m) {
    const base = normalizeIp(m[1]);
    const bits = Number(m[2]);
    return base && IPV4.test(base) && bits >= 0 && bits <= 32 ? `${base}/${bits}` : null;
  }
  return normalizeIp(s);
}

export function parseIpList(raw: unknown): string[] {
  const items = Array.isArray(raw) ? raw.map(String) : String(raw || '').split(/[\s,;]+/);
  const out = new Set<string>();
  for (const it of items) {
    const n = normalizeWhitelistEntry(it);
    if (n) out.add(n);
  }
  return [...out].slice(0, 200);
}

export function ipMatchesList(ip: string | null, list: string[]) {
  if (!ip) return false;
  for (const entry of list) {
    if (entry.includes('/')) {
      const [base, bitsRaw] = entry.split('/');
      if (!IPV4.test(ip)) continue;
      const bits = Number(bitsRaw);
      const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
      if ((ipv4ToInt(ip) & mask) === (ipv4ToInt(base) & mask)) return true;
    } else if (entry === ip) return true;
  }
  return false;
}

export function envWhitelistEnabled() {
  return String(process.env.SANDBOX_IP_WHITELIST_ENABLED || '').trim().toLowerCase() === 'true';
}

export function envWhitelistIps() {
  return parseIpList(process.env.SANDBOX_ALLOWED_IPS || '');
}

/** Cesty, které whitelist nikdy neblokuje (healthcheck, cron se secretem, příchozí webhooky služeb). */
export function isWhitelistExemptPath(pathname: string) {
  return (
    pathname === '/api/health' ||
    pathname.startsWith('/api/cron/') ||
    pathname.startsWith('/api/webhooks/')
  );
}

/** Zbývající čas: „2 h 14 min“, pod hodinu „14 min 5 s“. Stejný formát počítá i skript na stránce. */
function formatRemaining(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  if (d) return `${d} d ${h} h ${m} min`;
  if (h) return `${h} h ${m} min`;
  return m ? `${m} min ${total % 60} s` : `${total} s`;
}

function untilSentence(end: Date, now: Date, cs: boolean) {
  const w = describePragueMoment(end, now, cs ? 'cs' : 'en');
  if (cs) {
    const when = w.day === 'today' ? `dnešních ${w.time}` : w.day === 'tomorrow' ? `zítřejších ${w.time}` : `${w.date} ${w.time}`;
    return `Omezení potrvá do ${when}`;
  }
  const when = w.day === 'today' ? `${w.time} today` : w.day === 'tomorrow' ? `${w.time} tomorrow` : `${w.date} ${w.time}`;
  return `The restriction lasts until ${when}`;
}

/** Formulář žádosti o povolení IP. IP je jen pro zobrazení – server si ji zjišťuje sám. */
function ipRequestForm(cs: boolean, ip: string) {
  const t = (c: string, e: string) => (cs ? c : e);
  const messages = {
    CREATED: t('Žádost byla odeslána. Po schválení stránku obnovte.', 'Your request has been sent. Reload the page once it is approved.'),
    PENDING: t('Pro tuto IP už jedna žádost čeká na schválení.', 'A request for this IP is already waiting for approval.'),
    ALREADY_ALLOWED: t('Tato IP už je povolená. Obnovte prosím stránku za chvíli.', 'This IP is already allowed. Please reload the page in a moment.'),
    RATE_LIMITED: t('Příliš mnoho žádostí, zkuste to za hodinu.', 'Too many requests, try again in an hour.'),
    INVALID_NAME: t('Vyplňte jméno (2–100 znaků).', 'Enter your name (2–100 characters).'),
    INVALID_EMAIL: t('E-mail nemá platný tvar.', 'The e-mail address is not valid.'),
    INVALID_REASON: t('Důvod může mít nejvýše 300 znaků.', 'The reason can have at most 300 characters.'),
    ERROR: t('Žádost se nepodařilo odeslat. Zkuste to později.', 'The request could not be sent. Please try again later.'),
  };
  const form = `<details><summary>${t('Požádat o přidání této IP do whitelistu', 'Request adding this IP to the whitelist')}</summary>
<form id="f" novalidate><label>${t('Vaše IP adresa', 'Your IP address')}<input readonly value="${ip}"></label>
<label>${t('Jméno', 'Name')} *<input name="name" required minlength="2" maxlength="100" autocomplete="name"></label>
<label>${t('E-mail (nepovinný, pošleme potvrzení o schválení)', 'E-mail (optional, we will confirm the approval)')}<input name="email" type="email" maxlength="200" autocomplete="email"></label>
<label>${t('Důvod / poznámka', 'Reason / note')}<textarea name="reason" rows="2" maxlength="300" placeholder="${t('např. práce z domova', 'e.g. working from home')}"></textarea></label>
<div class="hp" aria-hidden="true"><label>Website<input name="website" tabindex="-1" autocomplete="off"></label></div>
<button type="submit">${t('Odeslat žádost', 'Send request')}</button><p id="m" role="status"></p></form></details>`;
  const script = `<script>(function(){var f=document.getElementById('f'),m=document.getElementById('m'),b=f.querySelector('button'),M=${JSON.stringify(messages)};
f.addEventListener('submit',function(e){e.preventDefault();b.disabled=true;m.textContent='…';
var v=function(n){return f.elements.namedItem(n).value};
fetch('/api/security/ip-whitelist-request',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:v('name'),email:v('email'),reason:v('reason'),website:v('website')})})
.then(function(r){return r.json()}).then(function(d){m.textContent=M[d.code]||M.ERROR;b.disabled=d.code==='CREATED'||d.code==='PENDING'||d.code==='ALREADY_ALLOWED'})
.catch(function(){m.textContent=M.ERROR;b.disabled=false})})})();</script>`;
  return { form, script };
}

/** endsAt = známý konec aktivního okna; null = omezení do odvolání. */
export function ipBlockedHtml(lang: 'cs' | 'en', ip: string | null, endsAt: Date | null = null, now: Date = new Date()) {
  const cs = lang !== 'en';
  const title = cs ? 'Přístup omezen' : 'Access restricted';
  const msg = cs
    ? 'Vaše IP není v seznamu povolených, kontaktujte prosím správce webu'
    : 'Your IP address is not on the allowed list, please contact the site administrator';
  const ipLine = ip ? `${cs ? 'Vaše IP' : 'Your IP'}: <code>${ip.replace(/[^0-9a-f:.]/gi, '')}</code>` : '';
  const remainingMs = endsAt ? Math.max(0, endsAt.getTime() - now.getTime()) : 0;
  const window = endsAt
    ? `<div class="t"><strong>${untilSentence(endsAt, now, cs)}</strong><span id="l">${cs ? 'Zbývá' : 'Remaining'} <b id="r">${formatRemaining(remainingMs)}</b></span>
<a id="a" href="" hidden>${cs ? 'Obnovit stránku' : 'Reload the page'}</a></div>`
    : `<div class="t"><strong>${cs ? 'Omezení je aktivní do odvolání.' : 'The restriction is active until further notice.'}</strong></div>`;
  // Konec se počítá ze zbývající doby, takže nevadí špatně nastavené hodiny návštěvníka.
  const script = endsAt
    ? `<script>(function(){var end=Date.now()+${Math.round(remainingMs)},r=document.getElementById('r');
function f(ms){var t=Math.max(0,Math.ceil(ms/1000)),d=Math.floor(t/86400),h=Math.floor(t%86400/3600),m=Math.floor(t%3600/60);
return d?d+' d '+h+' h '+m+' min':h?h+' h '+m+' min':m?m+' min '+t%60+' s':t+' s'}
function tick(){var left=end-Date.now();r.textContent=f(left);if(left>0)return;clearInterval(i);
document.getElementById('l').textContent=${JSON.stringify(cs ? 'Omezení skončilo, stránka se obnoví…' : 'The restriction has ended, reloading…')};
document.getElementById('a').hidden=false;setTimeout(function(){location.reload()},3000)}
var i=setInterval(tick,1000);tick()})();</script>`
    : '';
  const { form: requestForm, script: requestScript } = ip ? ipRequestForm(cs, ip.replace(/[^0-9a-f:.]/gi, '')) : { form: '', script: '' };
  return `<!DOCTYPE html><html lang="${cs ? 'cs' : 'en'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title} · Pupen</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#fafaf9;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1c1917}
.c{max-width:440px;margin:24px;background:#fff;border:2px solid #000;border-radius:28px;padding:40px;text-align:center;box-shadow:8px 8px 0 #16a34a}
h1{font-size:24px;margin:0 0 12px;font-weight:900}
p{margin:0 0 16px;line-height:1.55;color:#44403c;font-weight:600}small{color:#78716c}code{background:#f5f5f4;padding:2px 6px;border-radius:6px}
.t{background:#f0fdf4;border-radius:16px;padding:14px;margin:0 0 16px;display:flex;flex-direction:column;gap:6px;line-height:1.5}.t a{color:#16a34a;font-weight:800}
details{margin:0 0 16px;text-align:left;border:1px solid #e7e5e4;border-radius:16px;padding:12px 14px}summary{cursor:pointer;font-weight:800;text-align:center}
form{display:flex;flex-direction:column;gap:10px;margin-top:12px}label{display:flex;flex-direction:column;gap:4px;font-size:13px;font-weight:700}
input,textarea{font:inherit;padding:8px 10px;border:1px solid #d6d3d1;border-radius:10px;width:100%;box-sizing:border-box}input[readonly]{background:#f5f5f4}
button{font:inherit;font-weight:900;padding:10px;border:0;border-radius:12px;background:#000;color:#fff;cursor:pointer}button:disabled{opacity:.5;cursor:default}
.hp{position:absolute;left:-9999px}#m{margin:0;font-size:14px;text-align:center}</style></head>
<body><main class="c"><h1>${title}</h1><p>${msg}</p>${window}${requestForm}<small>${ipLine}</small></main>${script}${requestScript}</body></html>`;
}
