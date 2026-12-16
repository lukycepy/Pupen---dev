/** Doplňky kalendáře: dostupnost a heatmapa (čisté funkce, bez 'use client'). */
export const AVAILABILITY_KINDS = ['vacation', 'exam', 'busy'] as const;
export type AvailabilityKind = (typeof AVAILABILITY_KINDS)[number];

export type Semester = 'winter' | 'summer' | 'break';
/** Zimní semestr září–leden (patří k roku, kdy začal), letní únor–červen, prázdniny červenec–srpen. */
export function semesterOf(day: string): { year: number; semester: Semester } {
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  if (month === 1) return { year: year - 1, semester: 'winter' };
  if (month >= 9) return { year, semester: 'winter' };
  return { year, semester: month <= 6 ? 'summer' : 'break' };
}

/** Počty akcí po měsících seskupené do semestrů, od nejnovějšího. */
export function heatmap(days: string[]) {
  const rows = new Map<string, { year: number; semester: Semester; months: Record<string, number>; total: number }>();
  for (const day of days) {
    const s = semesterOf(day);
    const key = `${s.year}-${{ summer: 1, break: 2, winter: 3 }[s.semester]}`;
    const row = rows.get(key) ?? { ...s, months: {}, total: 0 };
    const month = String(Number(day.slice(5, 7)));
    row.months[month] = (row.months[month] ?? 0) + 1;
    row.total++;
    rows.set(key, row);
  }
  return [...rows].sort((a, b) => b[0].localeCompare(a[0])).map(([, v]) => v);
}

export const SEMESTER_MONTHS: Record<Semester, number[]> = { winter: [9, 10, 11, 12, 1], summer: [2, 3, 4, 5, 6], break: [7, 8] };
