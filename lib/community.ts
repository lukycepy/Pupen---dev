/** Spolkový život: sdílené výpočty a typy (bez 'use client'). */
export const CERT_KINDS = ['isic', 'safety', 'first_aid', 'driving', 'photo', 'other'] as const;
export const PAGE_KINDS = ['benefit', 'wiki', 'contact', 'alumni'] as const;
export const ONBOARDING_STEPS = ['profile', 'bylaws', 'meeting', 'team', 'event'] as const;

export const points = (s: { hours: number; events: number; kudos: number }) => Math.round(s.hours * 10 + s.events * 5 + s.kudos * 2);
export const LEVELS = [0, 50, 150, 300] as const;
export const level = (p: number) => LEVELS.filter((min) => p >= min).length;

export const BADGES = ['first_event', 'regular', 'helper', 'workhorse', 'appreciated'] as const;
export function badges(s: { hours: number; events: number; kudos: number }): (typeof BADGES)[number][] {
  const rules = [s.events >= 1, s.events >= 10, s.hours >= 5, s.hours >= 40, s.kudos >= 5];
  return BADGES.filter((_, i) => rules[i]);
}

/** Začátek pololetí (akademický rok: od 1. 9. a od 1. 2.). */
export function semesterStart(today: string): string {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  return month >= 9 ? `${year}-09-01` : month >= 2 ? `${year}-02-01` : `${year - 1}-09-01`;
}

export const academicYearStart = (today: string) => `${Number(today.slice(5, 7)) >= 9 ? today.slice(0, 4) : Number(today.slice(0, 4)) - 1}-09-01`;

/** Která upomínka příspěvku dnes patří: 14 a 3 dny předem, jednou po splatnosti. */
export function feeReminder(dueOn: string, today: string, sent: string[]): '14' | '3' | 'overdue' | null {
  const days = Math.round((Date.parse(dueOn) - Date.parse(today)) / 86_400_000);
  const stage = days < 0 ? 'overdue' : days <= 3 ? '3' : days <= 14 ? '14' : null;
  return stage && !sent.includes(stage) ? stage : null;
}

export type ImportRow = { email: string; full_name: string; study_program: string; member_since: string | null };

/** CSV „e-mail;jméno;program;členem od“ (i s čárkou). Vrací platné řádky a čísla chybných a duplicitních. */
export function parseMemberCsv(text: string): { rows: ImportRow[]; invalid: number[]; duplicates: number[] } {
  const rows: ImportRow[] = [];
  const invalid: number[] = [];
  const duplicates: number[] = [];
  const seen = new Set<string>();
  text.replace(/^﻿/, '').split(/\r?\n/).forEach((line, i) => {
    if (!line.trim() || (i === 0 && /e-?mail/i.test(line) && !line.includes('@'))) return;
    const [email = '', name = '', program = '', since = ''] = line.split(line.includes(';') ? ';' : ',').map((c) => c.trim().replace(/^"|"$/g, ''));
    const key = email.toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(key) || name.length < 2 || (since && !/^\d{4}-\d{2}-\d{2}$/.test(since))) invalid.push(i + 1);
    else if (seen.has(key)) duplicates.push(i + 1);
    else {
      seen.add(key);
      rows.push({ email: key, full_name: name.slice(0, 120), study_program: program.slice(0, 120), member_since: since || null });
    }
  });
  return { rows: rows.slice(0, 1000), invalid, duplicates };
}
