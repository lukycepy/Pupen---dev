/** Finance: sdílené typy, výpočty a parsery (bez 'use client', bez externích služeb). */
export const FIN_CATEGORIES = ['refreshments', 'equipment', 'print_pr', 'it', 'rent', 'gifts', 'travel', 'fees', 'tickets', 'merch', 'membership', 'grant', 'sponsorship', 'other'] as const;
export type FinCategory = (typeof FIN_CATEGORIES)[number];
export const REIMBURSEMENT_STATUSES = ['submitted', 'treasurer', 'approved', 'paid', 'settled', 'rejected'] as const;

export type Account = { id: string; name: string; kind: 'bank' | 'cash'; account_number: string; iban: string; opening_balance: number; active: boolean; balance?: number };
export type Tx = {
  id: string; account_id: string | null; booked_on: string; amount: number; activity: 'main' | 'side'; category: string; description: string;
  counterparty: string; counterparty_account: string; vs: string; project: string; event_id: string | null; grant_id: string | null; eligible: boolean;
  collection_id: string | null; donation: 'money' | 'in_kind' | 'sponsorship' | null; doc_number: string; source: string;
  match_type: string | null; match_id: string | null; match_diff: number; storno_of: string | null; attachments: string[];
};
export type Invoice = {
  id: string; direction: 'issued' | 'received'; number: string; partner_id: string | null; party_name: string; party_email: string; party_ico: string; party_account: string;
  description: string; amount: number; issued_on: string; due_on: string; vs: string; status: 'open' | 'paid' | 'cancelled'; event_id: string | null; attachments: string[];
};
export type Reimbursement = {
  id: string; user_id: string | null; claimant_name: string; kind: 'receipt' | 'travel' | 'advance'; amount: number; spent_on: string; category: string; event_id: string | null;
  account_number: string; note: string; km: number | null; receipts: string[]; status: (typeof REIMBURSEMENT_STATUSES)[number];
  treasurer_by: string | null; chair_by: string | null; settled_amount: number | null; created_at: string;
};
export type FinConfig = { treasurer_emails: string[]; chair_user_id: string | null; vat_limit: number; travel_rate: number; creditor_name: string };
export const DEFAULT_FIN_CONFIG: FinConfig = { treasurer_emails: [], chair_user_id: null, vat_limit: 2_000_000, travel_rate: 6, creditor_name: 'Pupen' };

export const money = (n: number) => `${n.toLocaleString('cs-CZ', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} Kč`;

/** České číslo účtu [předčíslí-]číslo/kód s kontrolou modulo 11 (FIN-031). */
export function parseCzAccount(value: string): { prefix: string; number: string; bank: string } | null {
  const m = /^(?:(\d{1,6})-)?(\d{2,10})\/(\d{4})$/.exec(value.replace(/\s+/g, ''));
  if (!m) return null;
  const mod11 = (digits: string) => [...digits.padStart(10, '0')].reduce((sum, d, i) => sum + Number(d) * [6, 3, 7, 9, 10, 5, 8, 4, 2, 1][i], 0) % 11 === 0;
  const prefix = m[1] ?? '';
  return mod11(prefix) && mod11(m[2]) && Number(m[2]) > 0 ? { prefix, number: m[2], bank: m[3] } : null;
}

function mod97(value: string): number {
  let r = 0;
  for (const c of value) for (const d of /[A-Z]/.test(c) ? String(c.charCodeAt(0) - 55) : c) r = (r * 10 + Number(d)) % 97;
  return r;
}

/** Vrátí IBAN z českého čísla účtu nebo platného IBAN, jinak null. */
export function toIban(value: string): string | null {
  const compact = value.replace(/\s+/g, '').toUpperCase();
  if (/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(compact)) return mod97(compact.slice(4) + compact.slice(0, 4)) === 1 ? compact : null;
  const a = parseCzAccount(value);
  if (!a) return null;
  const bban = a.bank + a.prefix.padStart(6, '0') + a.number.padStart(10, '0');
  return `CZ${String(98 - mod97(`${bban}CZ00`)).padStart(2, '0')}${bban}`;
}

export type BankRow = { date: string; amount: number; vs: string; counterparty: string; account: string; message: string; externalId: string };

const toDate = (v: string) => {
  const cz = /^(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4})/.exec(v.trim());
  if (cz) return `${cz[3]}-${cz[2].padStart(2, '0')}-${cz[1].padStart(2, '0')}`;
  return /^\d{4}-\d{2}-\d{2}/.test(v.trim()) ? v.trim().slice(0, 10) : '';
};
const toAmount = (v: string) => Number(v.replace(/[\s ]|CZK|Kč/gi, '').replace(',', '.'));
const cleanVs = (v: string) => v.replace(/\D/g, '').replace(/^0+/, '').slice(0, 10);
const hashRow = (parts: (string | number)[]) => parts.join('|').slice(0, 200);

function parseCsv(text: string): BankRow[] {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  const split = (line: string, sep: string) => [...line.matchAll(new RegExp(`(?:^|${sep})("(?:[^"]|"")*"|[^${sep}]*)`, 'g'))].map((m) => m[1].replace(/^"|"$/g, '').replace(/""/g, '"').trim());
  const header = lines.findIndex((l) => /(datum|date)/i.test(l) && /(objem|částka|castka|amount)/i.test(l));
  if (header < 0) return [];
  const sep = lines[header].includes(';') ? ';' : ',';
  const names = split(lines[header], sep).map((n) => n.toLowerCase());
  const col = (re: RegExp) => names.findIndex((n) => re.test(n));
  const i = { date: col(/datum|date/), amount: col(/objem|částka|castka|amount/), vs: col(/^vs$|variabil/), name: col(/název protiúčtu|protistran|counterparty|název/), account: col(/^protiúčet|číslo protiúčtu|account/), bank: col(/kód banky/), message: col(/zpráva|poznámka|message/), id: col(/id pohybu|id transakce|transaction id/) };
  return lines.slice(header + 1).map((line, n) => {
    const c = split(line, sep);
    const at = (k: number) => (k >= 0 ? (c[k] ?? '') : '');
    const date = toDate(at(i.date));
    const amount = toAmount(at(i.amount));
    const account = [at(i.account), at(i.bank)].filter(Boolean).join('/');
    return { date, amount, vs: cleanVs(at(i.vs)), counterparty: at(i.name).slice(0, 160), account: account.slice(0, 40), message: at(i.message).slice(0, 500), externalId: at(i.id) || hashRow([date, amount, cleanVs(at(i.vs)), account, at(i.message), n]) };
  }).filter((r) => r.date && Number.isFinite(r.amount) && r.amount !== 0);
}

/** ABO/GPC: záznamy 075 s pevnými pozicemi. */
function parseGpc(text: string): BankRow[] {
  return text.split(/\r?\n/).filter((l) => l.startsWith('075')).map((l) => {
    const d = l.slice(122, 128);
    const code = l.slice(60, 61);
    const sign = code === '1' || code === '5' ? -1 : 1;
    return { date: d ? `20${d.slice(4, 6)}-${d.slice(2, 4)}-${d.slice(0, 2)}` : '', amount: (sign * Number(l.slice(48, 60))) / 100, vs: cleanVs(l.slice(61, 71)), counterparty: l.slice(97, 117).trim(), account: l.slice(19, 35).replace(/^0+/, ''), message: '', externalId: hashRow(['gpc', l.slice(35, 48), d, l.slice(48, 60)]) };
  }).filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.date) && r.amount !== 0);
}

/** MT940: dvojice :61: (pohyb) a :86: (popis). */
function parseMt940(text: string): BankRow[] {
  const rows: BankRow[] = [];
  for (const block of text.split(/(?=^:61:)/m).filter((b) => b.startsWith(':61:'))) {
    const m = /^:61:(\d{6})(?:\d{4})?(R?[CD])[A-Z]?(\d+,\d*)/.exec(block);
    if (!m) continue;
    const info = (/^:86:([\s\S]*?)(?=^:\d|^-|$(?![\s\S]))/m.exec(block)?.[1] ?? '').replace(/\r?\n/g, ' ').trim();
    const date = `20${m[1].slice(0, 2)}-${m[1].slice(2, 4)}-${m[1].slice(4, 6)}`;
    const amount = (m[2] === 'D' || m[2] === 'RC' ? -1 : 1) * toAmount(m[3]);
    const vs = cleanVs(/VS[:\s]?(\d{1,10})/i.exec(info)?.[1] ?? '');
    rows.push({ date, amount, vs, counterparty: '', account: '', message: info.slice(0, 500), externalId: hashRow(['mt940', date, amount, info, rows.length]) });
  }
  return rows;
}

/** Import výpisu (FIN-037). */
export function parseStatement(format: 'csv' | 'gpc' | 'mt940', text: string): BankRow[] {
  return format === 'gpc' ? parseGpc(text) : format === 'mt940' ? parseMt940(text) : parseCsv(text);
}

/** Oznámení banky o pohybu (FIN-004): částka, VS a datum z textu e-mailu (Fio, Air Bank a podobné). */
export function parseBankEmail(text: string, received: string, messageId: string): BankRow | null {
  const amount = /(?:částka|castka|amount)\s*:?\s*([+-]?[\d\s ]+(?:[.,]\d{1,2})?)\s*(?:CZK|Kč)/i.exec(text);
  if (!amount) return null;
  let value = toAmount(amount[1]);
  if (!value || !Number.isFinite(value)) return null;
  if (value > 0 && /(odchozí|výdaj na kont|odepsán)/i.test(text)) value = -value;
  return { date: received.slice(0, 10), amount: value, vs: cleanVs(/\bVS\s*:?\s*(\d{1,10})|variabilní symbol\s*:?\s*(\d{1,10})/i.exec(text)?.slice(1).find(Boolean) ?? ''), counterparty: '', account: '', message: '', externalId: `email:${messageId}`.slice(0, 200) };
}

const xml = (s: string) => s.replace(/[<>&'"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** Hromadný příkaz SEPA pain.001.001.03 v CZK pro import do banky (FIN-009). */
export function buildSepaXml(debtor: { name: string; iban: string }, payments: { id: string; name: string; iban: string; amount: number; vs: string; note: string }[], now: Date): string {
  const sum = payments.reduce((s, p) => s + p.amount, 0).toFixed(2);
  const id = `PUPEN-${now.toISOString().replace(/\D/g, '').slice(0, 14)}`;
  const tx = payments
    .map((p) => `<CdtTrfTxInf><PmtId><EndToEndId>${p.vs ? `/VS/${p.vs}` : p.id.replace(/-/g, '')}</EndToEndId></PmtId><Amt><InstdAmt Ccy="CZK">${p.amount.toFixed(2)}</InstdAmt></Amt><Cdtr><Nm>${xml(p.name.slice(0, 70))}</Nm></Cdtr><CdtrAcct><Id><IBAN>${p.iban}</IBAN></Id></CdtrAcct><RmtInf><Ustrd>${xml(p.note.slice(0, 140) || 'Pupen')}</Ustrd></RmtInf></CdtTrfTxInf>`)
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?><Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.03"><CstmrCdtTrfInitn><GrpHdr><MsgId>${id}</MsgId><CreDtTm>${now.toISOString().slice(0, 19)}</CreDtTm><NbOfTxs>${payments.length}</NbOfTxs><CtrlSum>${sum}</CtrlSum><InitgPty><Nm>${xml(debtor.name)}</Nm></InitgPty></GrpHdr><PmtInf><PmtInfId>${id}-1</PmtInfId><PmtMtd>TRF</PmtMtd><ReqdExctnDt>${now.toISOString().slice(0, 10)}</ReqdExctnDt><Dbtr><Nm>${xml(debtor.name)}</Nm></Dbtr><DbtrAcct><Id><IBAN>${debtor.iban}</IBAN></Id></DbtrAcct><DbtrAgt><FinInstnId><Othr><Id>NOTPROVIDED</Id></Othr></FinInstnId></DbtrAgt>${tx}</PmtInf></CstmrCdtTrfInitn></Document>`;
}

/** Bod zvratu placené akce (FIN-042): kolik lístků pokryje pevné náklady; null = nikdy. */
export function breakEven(fixedCosts: number, price: number, unitCost: number): number | null {
  if (price - unitCost <= 0) return fixedCosts > 0 ? null : 0;
  return Math.ceil(Math.max(0, fixedCosts) / (price - unitCost));
}

/** Akademický semestr (FIN-024): zimní říjen–únor, letní březen–září. */
export function semesterOf(date: string): string {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  if (m >= 3 && m <= 9) return `LS ${y}`;
  const start = m >= 10 ? y : y - 1;
  return `ZS ${start}/${String(start + 1).slice(2)}`;
}

/** Bez stornovaných zápisů i jejich storen: do přehledů nepatří ani jeden. */
export function withoutReversed<T extends { id: string; storno_of: string | null }>(txs: T[]): T[] {
  const reversed = new Set(txs.map((t) => t.storno_of).filter(Boolean));
  return txs.filter((t) => !t.storno_of && !reversed.has(t.id));
}

/** Příjmy a výdaje po klíči (měsíc, semestr…); darované věci nejsou peníze. */
export function cashflow(txs: Pick<Tx, 'booked_on' | 'amount' | 'donation'>[], key: (date: string) => string) {
  const out = new Map<string, { income: number; expense: number }>();
  for (const t of txs) {
    if (t.donation === 'in_kind') continue;
    const k = key(t.booked_on);
    const row = out.get(k) ?? { income: 0, expense: 0 };
    if (t.amount > 0) row.income += t.amount;
    else row.expense -= t.amount;
    out.set(k, row);
  }
  return [...out].sort((a, b) => a[0].localeCompare(b[0]));
}
