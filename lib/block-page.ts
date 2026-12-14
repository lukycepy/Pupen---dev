/**
 * Stránka blokace IP whitelistu (HTTP 403). Čisté funkce bez DB a bez server-only závislostí:
 * stejný renderer používá proxy.ts i živý náhled v administraci.
 */
import cs from '@/dictionaries/cs.json';
import en from '@/dictionaries/en.json';

export type BlockPageLang = 'cs' | 'en';
export type BlockPageButtonVariant = 'primary' | 'secondary';

export type BlockPageButton = {
  id: string;
  label_cs: string;
  label_en: string;
  url: string;
  variant: BlockPageButtonVariant;
};

export type BlockPageSettings = {
  badge_cs: string;
  badge_en: string;
  title_cs: string;
  title_en: string;
  message_cs: string;
  message_en: string;
  image_url: string | null;
  image_alt_cs: string;
  image_alt_en: string;
  show_client_ip: boolean;
  buttons: BlockPageButton[];
  allow_ip_request: boolean;
  /** Adresy nejsou veřejné: proxy je z DB nedostává a do HTML se nikdy nevkládají. Prázdný odesílatel = EMAIL_FROM. */
  request_from_email: string;
  request_recipient_email: string;
};

export const BLOCK_PAGE_LIMITS = { badge: 40, title: 120, message: 1000, alt: 200, label: 60, url: 500, buttons: 6, email: 254, requesterNameMin: 2, requesterName: 100, requesterContact: 120, reason: 500 } as const;

/** Skryté pole formuláře, které člověk nevyplní. */
export const BLOCK_PAGE_HONEYPOT = 'pupen_hp';

// Přísnější než běžný test e-mailu: žádné seznamy adres ani hlavičková syntaxe.
const ADDRESS_RE = /^[^\s@<>,;:"()]+@[^\s@<>,;:"()]+\.[^\s@<>,;:"()]+$/;
export const isEmailAddress = (value: string) => value.length <= BLOCK_PAGE_LIMITS.email && ADDRESS_RE.test(value);

export const IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const ASSETS_BUCKET = 'public-assets';
export const BLOCK_PAGE_IMAGE_FOLDER = 'whitelist-page';

export const DEFAULT_BLOCK_PAGE: BlockPageSettings = {
  badge_cs: '',
  badge_en: '',
  title_cs: '',
  title_en: '',
  message_cs: cs.sandbox.ipBlocked,
  message_en: en.sandbox.ipBlocked,
  image_url: null,
  image_alt_cs: '',
  image_alt_en: '',
  show_client_ip: false,
  buttons: [],
  allow_ip_request: false,
  request_from_email: 'noreply@pupen.org',
  request_recipient_email: 'cepelak@pupen.org',
};

// Mezery, řídicí znaky a zpětné lomítko prohlížeče v URL různě normalizují, proto je odmítáme rovnou.
const UNSAFE_URL_CHARS = /[\u0000- \u007f-\u009f\\]/;

/** Povolené jen https://, mailto:, tel: a cesta na tomto webu začínající jedním „/“. */
export function isSafeButtonUrl(url: string): boolean {
  if (!url || url.length > BLOCK_PAGE_LIMITS.url || UNSAFE_URL_CHARS.test(url)) return false;
  if (url.startsWith('/')) return !url.startsWith('//');
  if (url.startsWith('mailto:') || url.startsWith('tel:')) return url.length > url.indexOf(':') + 1;
  return isHttpsUrl(url);
}

function isHttpsUrl(url: string): boolean {
  if (!url.startsWith('https://') || url.startsWith('https:///')) return false;
  try {
    return new URL(url).hostname.length > 0;
  } catch {
    return false;
  }
}

/**
 * Obrázek musí být na https:// (zablokovaný návštěvník soubory z tohoto webu nenačte).
 * Výjimkou je vlastní Supabase Storage, která při lokálním vývoji běží na http.
 */
export function isSafeImageUrl(url: string): boolean {
  if (!url || url.length > BLOCK_PAGE_LIMITS.url || UNSAFE_URL_CHARS.test(url)) return false;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, '');
  if (supabaseUrl && url.startsWith(`${supabaseUrl}/storage/v1/object/public/${ASSETS_BUCKET}/`)) return true;
  return isHttpsUrl(url);
}

/** Obranné čtení hodnoty z DB nebo rozepsaného formuláře: neplatné položky zahodí, nikdy nepadá. */
export function parseBlockPage(value: unknown): BlockPageSettings {
  const obj = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const image = typeof obj.image_url === 'string' ? obj.image_url.trim() : '';

  const buttons: BlockPageButton[] = [];
  for (const raw of Array.isArray(obj.buttons) ? obj.buttons : []) {
    if (buttons.length >= BLOCK_PAGE_LIMITS.buttons) break;
    const b = (raw ?? {}) as Record<string, unknown>;
    const label_cs = text(b.label_cs, BLOCK_PAGE_LIMITS.label);
    const url = typeof b.url === 'string' ? b.url.trim() : '';
    if (!label_cs || !isSafeButtonUrl(url)) continue;
    buttons.push({
      id: text(b.id, 40) || `button-${buttons.length + 1}`,
      label_cs,
      label_en: text(b.label_en, BLOCK_PAGE_LIMITS.label),
      url,
      variant: b.variant === 'secondary' ? 'secondary' : 'primary',
    });
  }

  const address = (v: unknown, fallback: string) => (typeof v === 'string' && isEmailAddress(v.trim()) ? v.trim() : fallback);

  return {
    badge_cs: text(obj.badge_cs, BLOCK_PAGE_LIMITS.badge),
    badge_en: text(obj.badge_en, BLOCK_PAGE_LIMITS.badge),
    title_cs: text(obj.title_cs, BLOCK_PAGE_LIMITS.title),
    title_en: text(obj.title_en, BLOCK_PAGE_LIMITS.title),
    message_cs: text(obj.message_cs, BLOCK_PAGE_LIMITS.message) || DEFAULT_BLOCK_PAGE.message_cs,
    message_en: text(obj.message_en, BLOCK_PAGE_LIMITS.message) || DEFAULT_BLOCK_PAGE.message_en,
    image_url: isSafeImageUrl(image) ? image : null,
    image_alt_cs: text(obj.image_alt_cs, BLOCK_PAGE_LIMITS.alt),
    image_alt_en: text(obj.image_alt_en, BLOCK_PAGE_LIMITS.alt),
    show_client_ip: obj.show_client_ip === true,
    buttons,
    allow_ip_request: obj.allow_ip_request === true,
    request_from_email: obj.request_from_email === '' ? '' : address(obj.request_from_email, DEFAULT_BLOCK_PAGE.request_from_email),
    request_recipient_email: address(obj.request_recipient_email, DEFAULT_BLOCK_PAGE.request_recipient_email),
  };
}

export function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

const LIGHT = '--bg:#fff;--fg:#000;--muted:#57534e;--accent:#16a34a;--on-accent:#fff;color-scheme:light';
const DARK = '--bg:#000;--fg:#fff;--muted:#a8a29e;--accent:#22c55e;--on-accent:#000;color-scheme:dark';

const STYLES = `:root{${LIGHT}}
@media (prefers-color-scheme:dark){:root{${DARK}}}
:root[data-theme=light]{${LIGHT}}
:root[data-theme=dark]{${DARK}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:1rem;font-family:Inter,system-ui,-apple-system,"Segoe UI",sans-serif;background:var(--bg);color:var(--fg)}
main{width:100%;max-width:36rem;padding:2.5rem;border:2px solid var(--fg);border-radius:2.5rem;text-align:center;overflow-wrap:anywhere}
.badge{display:inline-block;margin:0 0 1rem;padding:.35rem .9rem;border:2px solid var(--accent);border-radius:999px;color:var(--accent);font-size:.75rem;font-weight:900;letter-spacing:.12em;text-transform:uppercase}
img{display:block;max-width:100%;max-height:18rem;margin:0 auto 1.5rem;border:2px solid var(--fg);border-radius:1.5rem;object-fit:cover}
h1{margin:0 0 1rem;font-family:Montserrat,Inter,system-ui,sans-serif;color:var(--accent);font-size:2.25rem;line-height:1.15;font-weight:900;letter-spacing:-.02em}
.message{margin:0;font-weight:700;line-height:1.6;white-space:pre-line}
.ip{margin:1.5rem 0 0;padding:1rem;border:2px solid var(--fg);border-radius:1rem;display:flex;flex-wrap:wrap;gap:.75rem;align-items:center;justify-content:center;font-size:.875rem}
.ip span{color:var(--muted);font-weight:700}
.ip code{font-size:1rem;font-weight:700}
.actions{margin:1.75rem 0 0;display:flex;flex-wrap:wrap;gap:.75rem;justify-content:center}
.btn,button{display:inline-flex;align-items:center;justify-content:center;min-height:2.75rem;padding:.7rem 1.25rem;border:2px solid var(--fg);border-radius:1rem;background:var(--bg);color:var(--fg);font:inherit;font-size:.8rem;font-weight:900;letter-spacing:.08em;text-transform:uppercase;text-decoration:none;cursor:pointer}
.btn:hover,button:hover{border-color:var(--accent);color:var(--accent)}
.btn.primary{border-color:var(--accent);background:var(--accent);color:var(--on-accent)}
.btn.primary:hover{filter:brightness(1.08);color:var(--on-accent)}
.btn:focus-visible,button:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
details{margin:1.75rem 0 0;border:2px solid var(--fg);border-radius:1rem;text-align:left}
summary{padding:1rem;cursor:pointer;font-weight:900;text-align:center}
summary:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
form{padding:0 1rem 1rem;display:flex;flex-direction:column;gap:.9rem}
label{display:flex;flex-direction:column;gap:.35rem;font-size:.75rem;font-weight:900;letter-spacing:.08em;text-transform:uppercase}
input,textarea{width:100%;padding:.7rem .9rem;border:2px solid var(--fg);border-radius:.75rem;background:var(--bg);color:var(--fg);font:inherit;font-size:1rem;letter-spacing:normal;text-transform:none}
input[readonly]{color:var(--muted)}
input:focus,textarea:focus{outline:3px solid var(--accent);outline-offset:1px}
.gdpr{margin:0;color:var(--muted);font-size:.75rem;line-height:1.5}
.status{margin:0;font-weight:700;text-align:center}
.status:empty{display:none}
.sent label,.sent button,.sent .gdpr{display:none}
.hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}
[hidden]{display:none}
@media (max-width:480px){main{padding:1.5rem;border-radius:2rem}h1{font-size:1.75rem}.actions{flex-direction:column}}`;

// Skript je konstantní, žádná data se do něj neskládají (IP čte z DOM).
const COPY_SCRIPT = `(function(){var b=document.getElementById('copy-ip'),c=document.getElementById('client-ip');if(!b||!c)return;b.hidden=false;
function done(){b.textContent=b.getAttribute('data-copied')}
function fallback(){var r=document.createRange();r.selectNodeContents(c);var s=getSelection();s.removeAllRanges();s.addRange(r);try{if(document.execCommand('copy'))done()}catch(e){}}
b.addEventListener('click',function(){if(navigator.clipboard&&window.isSecureContext){navigator.clipboard.writeText(c.textContent).then(done,fallback)}else{fallback()}})})();`;

// Konstantní skript: texty čte z data atributů, údaje z polí formuláře.
const REQUEST_SCRIPT = `(function(){var box=document.getElementById('ip-request-box'),f=document.getElementById('ip-request');if(!box||!f)return;box.hidden=false;
var s=document.getElementById('ip-request-status'),b=f.querySelector('button[type=submit]');
function fail(t){b.disabled=false;s.textContent=t}
f.addEventListener('submit',function(e){e.preventDefault();b.disabled=true;s.textContent=f.dataset.sending;var d={lang:f.dataset.lang};new FormData(f).forEach(function(v,k){d[k]=v});
fetch('/api/public/ip-request',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(d)}).then(function(r){
if(r.ok){f.classList.add('sent');s.textContent=f.dataset.success;return}
fail(r.status===429?f.dataset.rate:r.status===400?f.dataset.invalid:r.status===403?f.dataset.disabled:f.dataset.error)},function(){fail(f.dataset.error)})})})();`;

function renderRequestForm(lang: BlockPageLang, ip: string, preview: boolean) {
  const t = (lang === 'en' ? en : cs).sandbox.request;
  const e = escapeHtml;
  const messages = { sending: t.sending, success: t.success, rate: t.errorRate, invalid: t.errorInvalid, disabled: t.errorDisabled, error: t.errorGeneric };
  const data = Object.entries(messages).map(([key, value]) => ` data-${key}="${e(value)}"`).join('');
  // Bez JavaScriptu formulář odeslat nejde, proto ho ukáže až skript (náhled v adminu ho ukazuje rovnou).
  return `<details id="ip-request-box"${preview ? ' open' : ' hidden'}><summary>${e(t.summary)}</summary>
<form id="ip-request" method="post" data-lang="${lang}"${data}>
<label>${e(t.ip)}<input value="${e(ip)}" readonly></label>
<label>${e(t.name)}<input name="requester_name" required minlength="${BLOCK_PAGE_LIMITS.requesterNameMin}" maxlength="${BLOCK_PAGE_LIMITS.requesterName}" autocomplete="name"></label>
<label>${e(t.contact)}<input name="requester_contact" maxlength="${BLOCK_PAGE_LIMITS.requesterContact}" autocomplete="email"></label>
<label>${e(t.reason)}<textarea name="reason" rows="3" maxlength="${BLOCK_PAGE_LIMITS.reason}"></textarea></label>
<div class="hp" aria-hidden="true"><input name="${BLOCK_PAGE_HONEYPOT}" tabindex="-1" autocomplete="off"></div>
<button type="${preview ? 'button' : 'submit'}" class="btn primary">${e(t.submit)}</button>
<p class="gdpr">${e(t.gdpr)}</p>
<p class="status" id="ip-request-status" role="status"></p>
</form></details>`;
}

type RenderOptions = {
  settings: BlockPageSettings;
  lang: BlockPageLang;
  clientIp?: string | null;
  /** Jen pro náhled v adminu: vynutí barevný režim a tlačítka nikam nevedou. */
  theme?: 'light' | 'dark';
  preview?: boolean;
};

export function renderBlockPage({ settings, lang, clientIp, theme, preview }: RenderOptions): string {
  const strings = (lang === 'en' ? en : cs).sandbox;
  // Vyplněné položky se zobrazí vždy; prázdné znamenají výchozí stránku (CUST-001).
  const s = settings;
  const pick = (csValue: string, enValue: string) => (lang === 'en' ? enValue || csValue : csValue);

  const badge = pick(s.badge_cs, s.badge_en);
  const title = pick(s.title_cs, s.title_en) || '403';
  const message = pick(s.message_cs, s.message_en);

  const image = s.image_url
    ? `<img src="${escapeHtml(s.image_url)}" alt="${escapeHtml(pick(s.image_alt_cs, s.image_alt_en))}" referrerpolicy="no-referrer">`
    : '';

  const showIp = s.show_client_ip && !!clientIp;
  const ip = showIp
    ? `<div class="ip"><span>${escapeHtml(strings.yourIp)}</span><code id="client-ip">${escapeHtml(clientIp)}</code><button type="button" id="copy-ip" data-copied="${escapeHtml(strings.copied)}" aria-live="polite"${preview ? '' : ' hidden'}>${escapeHtml(strings.copy)}</button></div>`
    : '';

  const buttons = s.buttons
    .map((b) => {
      const external = b.url.startsWith('https://') ? ' target="_blank" rel="noopener noreferrer"' : '';
      const href = preview ? '' : ` href="${escapeHtml(b.url)}"${external}`;
      return `<a class="btn ${b.variant === 'secondary' ? 'secondary' : 'primary'}"${href}>${escapeHtml(pick(b.label_cs, b.label_en))}</a>`;
    })
    .join('');

  const showForm = s.allow_ip_request && !!clientIp;
  const form = showForm ? renderRequestForm(lang, clientIp, !!preview) : '';
  const scripts = preview ? '' : [showIp ? COPY_SCRIPT : '', showForm ? REQUEST_SCRIPT : ''].filter(Boolean).map((js) => `<script>${js}</script>`).join('');

  return `<!DOCTYPE html>
<html lang="${lang}"${theme ? ` data-theme="${theme}"` : ''}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>403</title>
<style>${STYLES}</style></head>
<body><main>${badge ? `<p class="badge">${escapeHtml(badge)}</p>` : ''}${image}<h1>${escapeHtml(title)}</h1><p class="message">${escapeHtml(message)}</p>${ip}${buttons ? `<nav class="actions">${buttons}</nav>` : ''}${form}</main>${scripts}</body></html>`;
}
