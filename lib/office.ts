/** Dokumenty & certifikáty: sdílené typy a výpočty (bez 'use client'). */
export const DOC_VISIBILITIES = ['board', 'members', 'public'] as const;

export type Template = { key: string; name_cs: string; name_en: string; title_cs: string; title_en: string; body_cs: string; body_en: string; letterhead: boolean; verifiable: boolean; checklist: string[] };
export type Issued = { id: string; number: string; code: string; template_key: string | null; lang: 'cs' | 'en'; title: string; recipient_name: string; user_id: string | null; event_id: string | null; stamped: boolean; created_at: string; revoked_at: string | null; revoke_reason: string };
export type MinuteItem = { topic: string; discussion: string; decision: string; task: string; assignee: string | null; due: string | null };
export type Minutes = { id: string; title: string; meeting_date: string; attendees: string; items: MinuteItem[]; tasks_at: string | null };

const PLACEHOLDER = /\{\{\s*([a-z0-9_]{1,30})\s*\}\}/g;

/** Proměnné použité v šabloně (DOC-025). */
export function placeholders(...texts: string[]): string[] {
  return [...new Set(texts.flatMap((t) => [...t.matchAll(PLACEHOLDER)].map((m) => m[1])))];
}

/** Neznámá nebo prázdná proměnná zůstane jako linka k ručnímu vyplnění. */
export function fillTemplate(text: string, values: Record<string, string>): string {
  return text.replace(PLACEHOLDER, (_, key: string) => values[key]?.trim() || '______________');
}

export type Block =
  | { type: 'heading'; text: string }
  | { type: 'text'; text: string }
  | { type: 'check'; text: string }
  | { type: 'sign'; labels: string[] }
  | { type: 'table'; rows: string[][] }
  | { type: 'space' };

/** Jednoduché značení šablon: „# nadpis“, „[ ] položka“, „| a | b |“, „___ popisek“ (podpisové linky). */
export function parseBlocks(body: string): Block[] {
  const blocks: Block[] = [];
  for (const line of body.replace(/\r/g, '').split('\n')) {
    const last = blocks[blocks.length - 1];
    if (!line.trim()) blocks.push({ type: 'space' });
    else if (line.startsWith('# ')) blocks.push({ type: 'heading', text: line.slice(2).trim() });
    else if (line.startsWith('[ ] ')) blocks.push({ type: 'check', text: line.slice(4).trim() });
    else if (/^___(?!_)/.test(line)) {
      const label = line.slice(3).trim();
      if (last?.type === 'sign') last.labels.push(label);
      else blocks.push({ type: 'sign', labels: [label] });
    } else if (line.startsWith('|')) {
      const cells = line.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      if (last?.type === 'table') last.rows.push(cells);
      else blocks.push({ type: 'table', rows: [cells] });
    } else blocks.push({ type: 'text', text: line });
  }
  return blocks;
}

/** Odkaz „Přidat do profilu“ na LinkedIn (DOC-031); nic se neposílá, dokud uživatel neklikne. */
export function linkedInUrl(doc: { title: string; number: string; created_at: string }, verifyUrl: string): string {
  const date = new Date(doc.created_at);
  const q = new URLSearchParams({
    startTask: 'CERTIFICATION_NAME', name: doc.title, organizationName: 'Pupen', issueYear: String(date.getFullYear()),
    issueMonth: String(date.getMonth() + 1), certUrl: verifyUrl, certId: doc.number,
  });
  return `https://www.linkedin.com/profile/add?${q.toString()}`;
}
