/**
 * Parser e-mailových avíz o pohybu na účtu (Fio, Air Bank a obecný formát „Popisek: hodnota“).
 *
 * Banky posílají avíza jako prostý text s řádky typu `Částka: 1 500,00 CZK`, `VS: 1234`,
 * `Protiúčet: 123456789/0800`. Parser je záměrně tolerantní k pořadí řádků, diakritice
 * i oddělovačům tisíců a vrací jen příchozí platby v CZK – vše ostatní je `ignored` s důvodem.
 * Čistá funkce bez I/O (testovatelná).
 */

export type ParsedBankNotification =
  | {
      ok: true;
      parser: 'fio' | 'airbank' | 'generic';
      amount: number;
      currency: 'CZK';
      vs: string | null;
      ks: string | null;
      ss: string | null;
      counterpartyAccount: string | null;
      counterpartyName: string | null;
      message: string | null;
      bookedAt: string | null;
      bankReference: string | null;
    }
  | { ok: false; parser: 'fio' | 'airbank' | 'generic'; reason: 'NO_AMOUNT' | 'OUTGOING' | 'NOT_CZK' | 'NOT_PAYMENT' };

function fold(s: string) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Normalizuje text e-mailu: sjednotí konce řádků, odstraní nbsp a HTML zbytky. */
function normalizeText(text: string) {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .replace(/[   ]/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[ \t]+/g, ' ');
}

/** Najde hodnotu za některým z popisků (porovnává bez diakritiky, case-insensitive). */
function findLabel(lines: string[], labels: string[]): string | null {
  const folded = labels.map(fold);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const f = fold(line);
    for (const label of folded) {
      if (!f.startsWith(label)) continue;
      const rest = line.slice(label.length).replace(/^\s*[:=\-–]\s*/, '').trim();
      // Popisek musí končit dvojtečkou/mezerou, ne pokračovat slovem („VS“ ≠ „VSTUP“).
      const next = f.charAt(label.length);
      if (next && /[a-z0-9]/.test(next)) continue;
      if (rest) return rest;
    }
  }
  return null;
}

/** „+1 500,00 Kč“, „1.500,00 CZK“, „1500.00“ → { value, currency } */
export function parseCzechAmount(input: string): { value: number; currency: string | null } | null {
  const s = String(input || '').trim();
  const cur = s.match(/\b(CZK|EUR|USD|GBP|PLN|CHF)\b|Kč/i);
  const currency = cur ? (cur[0].toLowerCase() === 'kč' ? 'CZK' : cur[0].toUpperCase()) : null;
  const m = s.match(/([+-]?)\s*(\d{1,3}(?:[ .]\d{3})+|\d+)(?:[,.](\d{1,2}))?/);
  if (!m) return null;
  const int = m[2].replace(/[ .]/g, '');
  const dec = m[3] ? m[3].padEnd(2, '0') : '00';
  const value = Number(`${int}.${dec}`) * (m[1] === '-' ? -1 : 1);
  if (!Number.isFinite(value)) return null;
  return { value, currency };
}

function parseDate(input: string | null): string | null {
  if (!input) return null;
  const m = input.match(/(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/);
  if (!m) return null;
  const [, d, mo, y, h, mi] = m;
  // Avíza jsou v pražském čase; bez hodiny bereme poledne (bezpečně uvnitř dne v obou časových pásmech).
  const iso = `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}T${(h || '12').padStart(2, '0')}:${mi || '00'}:00+01:00`;
  const date = new Date(iso);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function digits(value: string | null, max = 10) {
  const d = String(value || '').replace(/\D/g, '');
  if (!d || /^0+$/.test(d)) return null;
  return d.slice(0, max);
}

function detectParser(from: string): 'fio' | 'airbank' | 'generic' {
  const f = from.toLowerCase();
  if (f.endsWith('fio.cz') || f.includes('@fio.cz')) return 'fio';
  if (f.includes('airbank.cz')) return 'airbank';
  return 'generic';
}

const AMOUNT_LABELS = ['Částka', 'Připsaná částka', 'Přijatá částka', 'Částka transakce', 'Objem', 'Amount', 'Credited amount'];
const VS_LABELS = ['VS', 'Variabilní symbol', 'Var. symbol', 'Variable symbol'];
const KS_LABELS = ['KS', 'Konstantní symbol', 'Constant symbol'];
const SS_LABELS = ['SS', 'Specifický symbol', 'Specific symbol'];
const ACCOUNT_LABELS = ['Protiúčet', 'Z účtu', 'Účet plátce', 'Číslo protiúčtu', 'Od účtu', 'Counter-account', 'Counter account', 'From account'];
const NAME_LABELS = ['Název protiúčtu', 'Plátce', 'Jméno plátce', 'Odesílatel platby', 'Odesílatel', 'Název plátce', 'Payer', 'Counterparty'];
const MESSAGE_LABELS = ['Zpráva příjemci', 'Zpráva pro příjemce', 'Zpráva', 'Poznámka', 'Message for recipient', 'Message'];
const DATE_LABELS = ['Datum', 'Datum zaúčtování', 'Datum pohybu', 'Datum splatnosti', 'Date'];
const REF_LABELS = ['ID pohybu', 'ID transakce', 'Číslo transakce', 'Transaction ID'];

const OUTGOING_RE = /(vydaj z|vydaj na|odchozi platba|odepsan|odepsano|debet|platba kartou|outgoing|debited)/;
const INCOMING_RE = /(prijem na|prijem|prichozi platba|prichozi|pripsan|pripsano|kredit|incoming|credited|received)/;

export function parseBankNotification(input: { text: string; from: string; subject?: string | null }): ParsedBankNotification {
  const parser = detectParser(input.from || '');
  const text = normalizeText(input.text);
  const lines = text.split('\n');
  const head = fold(`${input.subject || ''}\n${text.slice(0, 600)}`);

  const amountRaw = findLabel(lines, AMOUNT_LABELS);
  if (!amountRaw) return { ok: false, parser, reason: INCOMING_RE.test(head) ? 'NO_AMOUNT' : 'NOT_PAYMENT' };
  const amount = parseCzechAmount(amountRaw);
  if (!amount) return { ok: false, parser, reason: 'NO_AMOUNT' };

  if (OUTGOING_RE.test(head) && !INCOMING_RE.test(fold(input.subject || ''))) return { ok: false, parser, reason: 'OUTGOING' };
  if (amount.value <= 0) return { ok: false, parser, reason: 'OUTGOING' };

  const currencyRaw = findLabel(lines, ['Měna', 'Currency']);
  const currency = amount.currency || (currencyRaw ? parseCzechAmount(`0 ${currencyRaw}`)?.currency || currencyRaw.trim().toUpperCase() : 'CZK');
  if (currency !== 'CZK') return { ok: false, parser, reason: 'NOT_CZK' };

  const account = findLabel(lines, ACCOUNT_LABELS);
  const accountMatch = account?.match(/(?:\d{1,6}-)?\d{2,10}\/\d{4}|[A-Z]{2}\d{2}[A-Z0-9 ]{10,30}/i);
  const message = findLabel(lines, MESSAGE_LABELS);

  return {
    ok: true,
    parser,
    amount: Math.round(amount.value * 100) / 100,
    currency: 'CZK',
    vs: digits(findLabel(lines, VS_LABELS)),
    ks: digits(findLabel(lines, KS_LABELS)),
    ss: digits(findLabel(lines, SS_LABELS)),
    counterpartyAccount: accountMatch ? accountMatch[0].replace(/\s+/g, '') : account ? account.slice(0, 64) : null,
    counterpartyName: (findLabel(lines, NAME_LABELS) || '').slice(0, 140) || null,
    message: message ? message.slice(0, 280) : null,
    bookedAt: parseDate(findLabel(lines, DATE_LABELS)),
    bankReference: (findLabel(lines, REF_LABELS) || '').replace(/[^\w-]/g, '').slice(0, 64) || null,
  };
}

/** Odesílatel je povolený, pokud odpovídá celé adrese nebo doméně (vč. subdomén) ze seznamu. */
export function isAllowedSender(from: string, allowed: string[]) {
  const addr = String(from || '').trim().toLowerCase();
  const domain = addr.split('@')[1] || '';
  if (!addr || !domain) return false;
  return allowed.some((entry) => {
    const e = entry.trim().toLowerCase();
    if (!e) return false;
    if (e.includes('@')) return e === addr;
    return domain === e || domain.endsWith(`.${e}`);
  });
}

/**
 * Ochrana proti podvrženým avízům: vyžadujeme výsledek ověření od našeho MTA
 * (hlavička Authentication-Results) – DKIM podpis domény odesílatele nebo DMARC pass.
 */
export function isAuthenticatedSender(authResults: string[], from: string) {
  const domain = (String(from || '').split('@')[1] || '').toLowerCase();
  if (!domain) return false;
  const base = domain.split('.').slice(-2).join('.');
  return authResults.some((h) => {
    const v = h.toLowerCase();
    const dkimOk = /dkim=pass/.test(v) && new RegExp(`header\\.(d|i)=@?([a-z0-9-]+\\.)*${base.replace(/\./g, '\\.')}`).test(v);
    const dmarcOk = /dmarc=pass/.test(v) && v.includes(base);
    return dkimOk || dmarcOk;
  });
}
