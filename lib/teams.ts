/**
 * Pracovní týmy spolku: jeden seznam klíčů pro všechny moduly (Kalendář, Úkoly, později Pracovní týmy).
 * Popisky jsou ve slovníku `calendar.teams`.
 */
export const TEAM_KEYS = ['leadership', 'pr', 'production', 'it', 'finance', 'education'] as const;
export type TeamKey = (typeof TEAM_KEYS)[number];
