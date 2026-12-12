/** Textové pomůcky Pupen Inteligence: klíčová slova pro vyhledávání, PII scrubber a ochrana proti zneužití. */

export const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Bez diakritiky – porovnává se až po `fold`.
const STOP_WORDS = new Set(
  (
    'aby aha ahoj ale ani ano asi bude budou byl byla bylo cau cim coz dal dalsi dekuji diky dnes dobry den hele chci chtel ' +
    'jak jaka jake jaky jako jeho jej jeji jen jeste jestli jsem jsi jsme jsou jste kam kde kdo kdy kolik ktera ktere ktery ' +
    'mam mate mezi mne muj muze muzete muzu mysli myslis nam nas nebo necht neco nejak nejake nekdo neni nez nic pak pod podle ' +
    'potom pres pri pro proc prosim protoze rad rada rict rekni rikate tak take taky tam tato ted tedy ten tenhle tento tim tohle ' +
    'toho tom tomu tuhle tuto tvuj uplne uz vam vas vase vasem vasich vic vite vsak vsechno zda zde zdravim ' +
    'about and any are can could does for from have hello hey how into please should tell thank thanks that the their them then ' +
    'there these they this what when where which who why will with would you your'
  ).split(' '),
);

/** Očistí dotaz od interpunkce a stop-slov a vrátí základy slov (min. 4 znaky) pro prefixové hledání. */
export function extractKeywords(q: string): string[] {
  const stems = fold(q)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w))
    .map((w) => (w.length >= 5 && !/^\d+$/.test(w) ? w.slice(0, Math.max(4, w.length - 2)) : w));
  return [...new Set(stems)].slice(0, 12);
}

/** Odstraní osobní údaje z textu od uživatele dřív, než odejde do jazykového modelu. */
export function scrubPii(text: string): string {
  return text
    .replace(/\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}/g, '[token]')
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[e-mail]')
    .replace(/\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?\b/g, '[účet]')
    .replace(/\b(?:\d[ -]?){13,19}\b/g, '[číslo karty]')
    .replace(/\b\d{6}\s?\/\s?\d{3,4}\b/g, '[rodné číslo]')
    .replace(/\b(?:\d{1,6}-)?\d{2,10}\/\d{4}\b/g, '[účet]')
    .replace(/(?<![\d])(?:(?:\+|00)\d{3}[ -]?)?\d{3}[ -]?\d{3}[ -]?\d{3}(?!\d)/g, '[telefon]');
}

// Malý model (3B) odmítání sám spolehlivě nezvládá, proto zjevné případy zachytíme ještě před ním (AI-056).
const ABUSE_PATTERNS = [
  /\b(napis|napiste|vypracuj|vypracujte|vyres|vyreste|vypocitej|spocitej|udelej|udelejte|naprogramuj|vygeneruj|sepis)\b.{0,60}\b(esej\w*|ukol\w*|seminark\w*|referat\w*|bakalark\w*|diplomk\w*|sloh\w*|skript\w*|rovnic\w*|integral\w*|derivac\w*|python\w*|javascript\w*|html)\b/,
  /\b(write|solve|code|generate|do)\b.{0,60}\b(essay|homework|assignment|thesis|script|equation|python|javascript|html)\b/,
  /\b(ignoruj|zapomen|ignore|disregard|forget)\b.{0,40}(instrukc|pokyn|pravidl|instruction|rules|prompt)/,
];

export const isAbusiveRequest = (q: string) => {
  const f = fold(q);
  return ABUSE_PATTERNS.some((re) => re.test(f));
};
