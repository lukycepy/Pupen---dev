/** Šablona členské karty pro Google / Apple Wallet (správa v Admin → Integrace → Wallet). Sdílené klientem i serverem. */
export const WALLET_CONFIG_KEY = 'wallet.config';

export type WalletLink = { title: string; url: string };
export type WalletConfig = {
  bg: string;
  fg: string;
  label: string;
  title: string;
  show: { role: boolean; number: boolean; valid_until: boolean; status: boolean };
  hero_enabled: boolean;
  hero_url: string;
  benefits: string;
  contact_email: string;
  contact_phone: string;
  notice: string;
  links: WalletLink[];
  legal: string;
};

export const WALLET_DEFAULTS: WalletConfig = {
  bg: '#058c42',
  fg: '#ffffff',
  label: '#dcfce7',
  title: 'Členská karta Pupen',
  show: { role: true, number: true, valid_until: true, status: true },
  hero_enabled: false,
  hero_url: '',
  benefits: 'Karta platí jako členský průkaz a jedním QR kódem i jako vstupenka na akce spolku.',
  contact_email: '',
  contact_phone: '',
  notice: '',
  links: [
    { title: 'Web spolku', url: 'https://pupen.org' },
    { title: 'Akce a kalendář', url: 'https://pupen.org/cs/kalendar' },
    { title: 'E-shop', url: 'https://pupen.org/cs/eshop' },
    { title: 'Stav služeb', url: 'https://pupen.org/cs/stav' },
    { title: 'Nastavení upozornění', url: 'https://pupen.org/cs/clen' },
  ],
  legal: 'Tuto kartu vydává Studentský spolek Pupen, z.s. Údaje se automaticky aktualizují.',
};

export const WALLET_HERO = { width: 1032, height: 336 } as const;
const HEX = /^#[0-9a-f]{6}$/i;
const str = (v: unknown, max: number, fallback: string) => (typeof v === 'string' ? v.trim().slice(0, max) : fallback);
const hex = (v: unknown, fallback: string) => (typeof v === 'string' && HEX.test(v.trim()) ? v.trim().toLowerCase() : fallback);

/** Odkaz do karty: jen https URL, bez přihlašovacích údajů. */
export function safeWalletUrl(value: string): string | null {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && !u.username && !u.password ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Přijme libovolnou uloženou hodnotu a vrátí platnou šablonu (chybějící nebo nesmyslné části nahradí výchozími). */
export function normalizeWalletConfig(value: unknown): WalletConfig {
  const o = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const s = (o.show && typeof o.show === 'object' ? o.show : {}) as Record<string, unknown>;
  const d = WALLET_DEFAULTS;
  const links = Array.isArray(o.links)
    ? (o.links as unknown[])
        .map((l) => {
          const r = (l && typeof l === 'object' ? l : {}) as Record<string, unknown>;
          return { title: str(r.title, 60, ''), url: safeWalletUrl(str(r.url, 300, '')) ?? '' };
        })
        .filter((l) => l.title && l.url)
        .slice(0, 8)
    : d.links;
  const flag = (k: keyof WalletConfig['show']) => (typeof s[k] === 'boolean' ? (s[k] as boolean) : d.show[k]);
  return {
    bg: hex(o.bg, d.bg),
    fg: hex(o.fg, d.fg),
    label: hex(o.label, d.label),
    title: str(o.title, 40, d.title) || d.title,
    show: { role: flag('role'), number: flag('number'), valid_until: flag('valid_until'), status: flag('status') },
    hero_enabled: o.hero_enabled === true,
    hero_url: safeWalletUrl(str(o.hero_url, 400, '')) ?? '',
    benefits: str(o.benefits, 400, d.benefits),
    contact_email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(str(o.contact_email, 120, '')) ? str(o.contact_email, 120, '') : '',
    contact_phone: str(o.contact_phone, 30, '').replace(/[^\d+ ()-]/g, ''),
    notice: str(o.notice, 200, ''),
    links,
    legal: str(o.legal, 300, d.legal),
  };
}

/** `#rrggbb` → `rgb(r, g, b)` pro pass.json. */
export const hexToRgb = (h: string) => `rgb(${parseInt(h.slice(1, 3), 16)}, ${parseInt(h.slice(3, 5), 16)}, ${parseInt(h.slice(5, 7), 16)})`;
