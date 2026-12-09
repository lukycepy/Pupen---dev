export type AppTheme = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'pupen_theme';
export const THEME_CHANGE_EVENT = 'pupen:themechange';

function canAccessWindow(): boolean {
  return typeof window !== 'undefined' && !!window.document;
}

export function readStoredTheme(): AppTheme | null {
  if (!canAccessWindow()) return null;
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === 'dark' || raw === 'light') return raw;
    // Legacy hodnota `system` mapujeme na světlý režim, aby web defaultně
    // startoval bíle, dokud si uživatel výslovně nezvolí tmavý režim.
    if (raw === 'system') return 'light';
    return null;
  } catch {
    return null;
  }
}

export function writeStoredTheme(theme: AppTheme) {
  if (!canAccessWindow()) return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // ignore QuotaExceeded / sandbox restrictions
  }
  try {
    window.dispatchEvent(new CustomEvent<{ theme: AppTheme }>(THEME_CHANGE_EVENT, {
      detail: { theme },
    }));
  } catch {
    // Older browsers – ignore
  }
}

export function getSystemTheme(): ResolvedTheme {
  if (!canAccessWindow() || !window.matchMedia) return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function resolveTheme(theme: AppTheme): ResolvedTheme {
  return theme === 'dark' ? 'dark' : 'light';
}

let themeTransitionTimer: number | undefined;

// Pozn.: prefers-reduced-motion / třídu .reduce-motion záměrně nerespektujeme –
// prolnutí barev není pohyb (WCAG 2.3.3) a na Windows s vypnutými animacemi
// by jinak bylo přepnutí vždy skokové.

function setThemeClasses(root: HTMLElement, theme: AppTheme, resolved: ResolvedTheme) {
  root.classList.toggle('dark', resolved === 'dark');
  root.dataset.theme = resolved;
  root.dataset.themePreference = theme;
  root.style.colorScheme = resolved;
}

export function applyThemeToDom(theme: AppTheme, opts?: { transition?: boolean }) {
  if (!canAccessWindow()) return;
  const resolved = resolveTheme(theme);
  const root = document.documentElement;

  // Idempotence: více posluchačů (ThemeSync, useAppTheme, toggly) volá tuto
  // funkci pro stejnou změnu. Pokud DOM už odpovídá, nic neměníme.
  if (
    root.classList.contains('dark') === (resolved === 'dark') &&
    root.dataset.theme === resolved &&
    root.dataset.themePreference === theme
  ) {
    return;
  }

  try {
    if (opts?.transition === false) {
      setThemeClasses(root, theme, resolved);
      return;
    }

    // 1) Nativní View Transitions: prohlížeč vyfotí starý a nový stav a udělá
    //    čistý cross-fade (viz ::view-transition-* v globals.css).
    const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
    if (typeof doc.startViewTransition === 'function') {
      doc.startViewTransition(() => setThemeClasses(root, theme, resolved));
      return;
    }

    // 2) Fallback: dočasná třída s transition na barvách, vynucený reflow,
    //    teprve pak přepnutí .dark.
    if (themeTransitionTimer) window.clearTimeout(themeTransitionTimer);
    root.classList.add('theme-transition');
    void root.offsetWidth;
    setThemeClasses(root, theme, resolved);
    themeTransitionTimer = window.setTimeout(() => {
      themeTransitionTimer = undefined;
      root.classList.remove('theme-transition');
    }, 340);
  } catch {
    setThemeClasses(root, theme, resolved);
  }
}

export function onSystemThemeChange(onChange: (resolved: ResolvedTheme) => void) {
  if (!canAccessWindow() || !window.matchMedia) return () => {};
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const handler = () => onChange(media.matches ? 'dark' : 'light');
  try {
    if (typeof media.addEventListener === 'function') media.addEventListener('change', handler);
    else (media as any).addListener?.(handler);
  } catch {}
  return () => {
    try {
      if (typeof media.removeEventListener === 'function') media.removeEventListener('change', handler);
      else (media as any).removeListener?.(handler);
    } catch {}
  };
}

export function onStorageThemeChange(onChange: (next: AppTheme) => void) {
  if (!canAccessWindow()) return () => {};
  const storageHandler = (e: StorageEvent) => {
    if (e.key !== THEME_STORAGE_KEY || e.newValue === e.oldValue) return;
    const v = e.newValue;
    if (v === 'dark' || v === 'light') onChange(v);
    else if (v === 'system') onChange('light');
  };
  const customHandler = (e: Event) => {
    const ce = e as CustomEvent<{ theme: AppTheme }>;
    if (ce?.detail?.theme) onChange(ce.detail.theme);
  };
  try { window.addEventListener('storage', storageHandler); } catch {}
  try { window.addEventListener(THEME_CHANGE_EVENT, customHandler as EventListener); } catch {}
  return () => {
    try { window.removeEventListener('storage', storageHandler); } catch {}
    try { window.removeEventListener(THEME_CHANGE_EVENT, customHandler as EventListener); } catch {}
  };
}
