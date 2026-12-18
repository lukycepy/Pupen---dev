/**
 * Sekce členského portálu `/clen` (parametr `?sekce=`). Záměrně mimo `MemberShell.tsx`: ten je 'use client'
 * a serverová stránka by z něj místo pole dostala jen klientskou referenci
 * (`MEMBER_SECTIONS.includes is not a function`, HTTP 500 na /cs/clen). Stejný problém řeší `lib/admin-tabs.ts`.
 */
export const MEMBER_SECTIONS = ['prehled', 'vstupenky', 'hlasovani', 'dokumenty', 'zapisy', 'adresar', 'profil'] as const;
export type MemberSection = (typeof MEMBER_SECTIONS)[number];

/** Platná sekce z parametru URL, jinak přehled. */
export function parseMemberSection(value: unknown): MemberSection {
  const raw = Array.isArray(value) ? value[0] : value;
  return (MEMBER_SECTIONS as readonly string[]).includes(String(raw)) ? (raw as MemberSection) : 'prehled';
}
