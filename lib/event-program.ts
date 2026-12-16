/** Program akce po blocích a týmové přihlášky (EVT-009/022/023). Čisté funkce a typy. */
export type EventBlock = {
  id: string;
  starts_at: string;
  ends_at: string;
  title_cs: string;
  title_en: string;
  location: string;
  signup: boolean;
  capacity: number | null;
};

export const BLOCK_COLUMNS = 'id, starts_at, ends_at, title_cs, title_en, location, signup, capacity';

export const pragueDay = (iso: string) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Prague' }).format(new Date(iso));

/** Bloky seskupené po kalendářních dnech (Europe/Prague), chronologicky. */
export function blocksByDay<T extends Pick<EventBlock, 'starts_at'>>(blocks: T[]): { day: string; items: T[] }[] {
  const out: { day: string; items: T[] }[] = [];
  for (const block of [...blocks].sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))) {
    const day = pragueDay(block.starts_at);
    const last = out[out.length - 1];
    if (last?.day === day) last.items.push(block);
    else out.push({ day, items: [block] });
  }
  return out;
}

/** Jména členů týmu z jednoho pole (čárka nebo nový řádek). */
export function teamMembers(raw: string): string[] {
  return raw.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
}

/** Tým = kapitán + uvedení členové; velikost musí být v rozmezí. */
export function teamSizeOk(team: { min: number; max: number }, others: number): boolean {
  return others + 1 >= team.min && others + 1 <= team.max;
}
