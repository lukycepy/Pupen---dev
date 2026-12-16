/** Nástroje správy: sdílené typy a čisté funkce (bez 'use client'). */
export const TEMPLATE_KEYS = ['ticket.registered', 'ticket.promoted', 'ticket.paid', 'ticket.cancelled', 'ticket.reminder', 'ticket.expired', 'community.received', 'community.approved', 'community.rejected', 'community.info'] as const;
export type TemplateKey = (typeof TEMPLATE_KEYS)[number];

export const maskEmail = (email: string) => email.replace(/^(.)[^@]*(@.*)$/, '$1***$2');

/** Tiché hodiny (ADM-050), i přes půlnoc; stejné hodnoty = vypnuto. */
export function isQuiet(hour: number, from: number, to: number): boolean {
  if (from === to) return false;
  return from < to ? hour >= from && hour < to : hour >= from || hour < to;
}

export const mentions = (text: string) => [...new Set([...text.matchAll(/(?:^|\s)@([\p{L}\p{N}_.-]{2,40})/gu)].map((m) => m[1].replace(/\.$/, '').toLowerCase()))];

/** Přepíše jen existující textové klíče slovníku (ADM-026); neznámé a netextové ignoruje. */
export function applyOverrides<T>(dict: T, rows: { key: string; value: string }[]): T {
  if (!rows.length) return dict;
  const copy = structuredClone(dict) as Record<string, unknown>;
  for (const { key, value } of rows) {
    const path = key.split('.');
    let node: Record<string, unknown> | undefined = copy;
    for (const part of path.slice(0, -1)) node = node && Object.hasOwn(node, part) && typeof node[part] === 'object' ? (node[part] as Record<string, unknown>) : undefined;
    const last = path[path.length - 1];
    if (node && Object.hasOwn(node, last) && typeof node[last] === 'string') node[last] = value;
  }
  return copy as T;
}
