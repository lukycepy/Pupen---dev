/**
 * Přístupnostní předvolby webu (velikost písma, vysoký kontrast, omezení animací, písmo pro dyslektiky).
 * Ukládají se do localStorage a na <html> se promítají jako data-atributy:
 *   data-font-scale="100|112|125" (+ CSS proměnná --font-scale), data-contrast="high",
 *   data-reduced-motion="true", data-dyslexic-font="true".
 * Inline bootstrap skript (A11Y_BOOTSTRAP_SCRIPT) je nastaví ještě před vykreslením, takže stránka neproblikne.
 */

export const A11Y_STORAGE_KEY = 'pupen_a11y_v1';
export const A11Y_CHANGE_EVENT = 'pupen:a11y-change';
export const FONT_SCALES = [100, 112, 125] as const;
export type FontScale = (typeof FONT_SCALES)[number];
/** 'system' = řídí se prefers-reduced-motion; 'reduce' = ručně vypnuté animace; 'allow' = ručně povolené. */
export type MotionPreference = 'system' | 'reduce' | 'allow';

export type A11yPrefs = {
  fontScale: FontScale;
  highContrast: boolean;
  motion: MotionPreference;
  dyslexicFont: boolean;
};

export const DEFAULT_A11Y_PREFS: A11yPrefs = { fontScale: 100, highContrast: false, motion: 'system', dyslexicFont: false };

export function normalizePrefs(raw: unknown): A11yPrefs {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof A11yPrefs, unknown>>;
  const fs = Number(o.fontScale);
  return {
    fontScale: (FONT_SCALES as readonly number[]).includes(fs) ? (fs as FontScale) : 100,
    highContrast: o.highContrast === true,
    motion: o.motion === 'reduce' || o.motion === 'allow' ? o.motion : 'system',
    dyslexicFont: o.dyslexicFont === true,
  };
}

export function readA11yPrefs(): A11yPrefs {
  try {
    const raw = window.localStorage.getItem(A11Y_STORAGE_KEY);
    return raw ? normalizePrefs(JSON.parse(raw)) : { ...DEFAULT_A11Y_PREFS };
  } catch {
    return { ...DEFAULT_A11Y_PREFS };
  }
}

export function systemPrefersReducedMotion() {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/** Výsledný stav: ruční volba má přednost, jinak systémové nastavení. */
export function isMotionReduced(prefs: Pick<A11yPrefs, 'motion'>, systemReduce = systemPrefersReducedMotion()) {
  return prefs.motion === 'reduce' || (prefs.motion === 'system' && systemReduce);
}

export function applyA11yPrefs(prefs: A11yPrefs, root: HTMLElement = document.documentElement) {
  root.dataset.fontScale = String(prefs.fontScale);
  root.style.setProperty('--font-scale', String(prefs.fontScale / 100));
  if (prefs.highContrast) root.dataset.contrast = 'high';
  else delete root.dataset.contrast;
  const reduce = isMotionReduced(prefs);
  root.dataset.reducedMotion = reduce ? 'true' : 'false';
  root.dataset.motionPreference = prefs.motion;
  if (prefs.dyslexicFont) root.dataset.dyslexicFont = 'true';
  else delete root.dataset.dyslexicFont;
}

export function writeA11yPrefs(prefs: A11yPrefs) {
  const next = normalizePrefs(prefs);
  try {
    const isDefault = JSON.stringify(next) === JSON.stringify(DEFAULT_A11Y_PREFS);
    if (isDefault) window.localStorage.removeItem(A11Y_STORAGE_KEY);
    else window.localStorage.setItem(A11Y_STORAGE_KEY, JSON.stringify(next));
  } catch { /* soukromý režim */ }
  applyA11yPrefs(next);
  try { window.dispatchEvent(new CustomEvent(A11Y_CHANGE_EVENT, { detail: next })); } catch {}
  return next;
}

/** Poslouchá změny z jiného panelu / záložky a ze systémového nastavení animací. */
export function subscribeA11yPrefs(cb: (p: A11yPrefs) => void) {
  const onLocal = (e: Event) => cb(normalizePrefs((e as CustomEvent).detail));
  const onStorage = (e: StorageEvent) => {
    if (e.key !== A11Y_STORAGE_KEY) return;
    const p = readA11yPrefs();
    applyA11yPrefs(p);
    cb(p);
  };
  let mq: MediaQueryList | null = null;
  const onMq = () => {
    const p = readA11yPrefs();
    applyA11yPrefs(p);
    cb(p);
  };
  window.addEventListener(A11Y_CHANGE_EVENT, onLocal);
  window.addEventListener('storage', onStorage);
  try {
    mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    mq.addEventListener('change', onMq);
  } catch {}
  return () => {
    window.removeEventListener(A11Y_CHANGE_EVENT, onLocal);
    window.removeEventListener('storage', onStorage);
    mq?.removeEventListener('change', onMq);
  };
}

/** Minifikovaná obdoba normalizePrefs + applyA11yPrefs pro vložení do <head> před hydratací. */
export const A11Y_BOOTSTRAP_SCRIPT = `(function(){try{var r=document.documentElement,p={};try{p=JSON.parse(localStorage.getItem('${A11Y_STORAGE_KEY}')||'{}')||{}}catch(e){}var f=[100,112,125].indexOf(Number(p.fontScale))>-1?Number(p.fontScale):100;r.dataset.fontScale=String(f);r.style.setProperty('--font-scale',String(f/100));if(p.highContrast===true)r.dataset.contrast='high';var m=p.motion==='reduce'||p.motion==='allow'?p.motion:'system',s=false;try{s=matchMedia('(prefers-reduced-motion: reduce)').matches}catch(e){}r.dataset.motionPreference=m;r.dataset.reducedMotion=(m==='reduce'||(m==='system'&&s))?'true':'false';if(p.dyslexicFont===true)r.dataset.dyslexicFont='true'}catch(e){}})();`;
