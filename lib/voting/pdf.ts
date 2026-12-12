import { BRAND, BrandDocument } from '@/lib/pdf/brandLayout';
import { formatDateTimePrague } from '@/lib/time/prague';
import { BODY_LABELS, THRESHOLD_LABELS, VOTE_TYPE_LABELS, type FormalVoteRow, type VoteTally } from '@/lib/voting/votes';
import { loadPdfStampImages } from '@/lib/pdf/stamp';

export type VotePdfInput = {
  vote: FormalVoteRow;
  tally: VoteTally;
  ballots: Array<{ voterName: string; option: string; weight: number; representedNames: string[]; castAt: string }>;
  receipts: Array<{ hash: string; option: string; weight: number }>;
  participantsCount: number;
  proxies: Array<{ grantorName: string; proxyName: string; createdAt: string; revokedAt: string | null }>;
  fingerprint: string;
  proxyRules: { deadlineHours: number; maxProxies: number };
  generatedBy: string;
};

/** PDF protokol o výsledku hlasování (výsledek, kvórum, jmenovitý seznam hlasů, plné moci, otisk). */
export async function buildVoteResultPdf(input: VotePdfInput) {
  const v = input.vote;
  const t = input.tally;
  const dt = (s: string | null | undefined) => (s ? formatDateTimePrague(s, 'cs') : '—');
  const optLabel = (key: string) => v.options.find((o) => o.key === key)?.label || key;
  const b = await BrandDocument.create({ title: `Protokol o výsledku hlasování – ${v.title}`, subject: 'Protokol o výsledku hlasování' });
  const code = `HL-${input.fingerprint.slice(0, 4).toUpperCase()}-${input.fingerprint.slice(4, 8).toUpperCase()}`;
  const issuedAt = new Date();
  const status =
    v.status === 'closed' ? 'uzavřeno' : v.status === 'cancelled' ? 'zrušeno' : v.status === 'published' ? 'probíhá / průběžný výsledek' : 'koncept';

  b.title({ eyebrow: 'Protokol o hlasování', title: v.title, subtitle: v.description || undefined });
  b.metaBox(
    [
      { label: 'Kód protokolu', value: code },
      { label: 'Orgán / forma', value: BODY_LABELS[v.body]?.cs || v.body },
      { label: 'Stav', value: `${status}${v.closed_at ? ` (${dt(v.closed_at)})` : ''}` },
      { label: 'Zahájení', value: dt(v.starts_at) },
      { label: 'Ukončení', value: dt(v.ends_at) },
      { label: 'Režim', value: v.is_secret ? 'tajné hlasování' : 'veřejné (jmenovité) hlasování' },
      { label: 'Typ volby', value: VOTE_TYPE_LABELS[v.vote_type || 'single']?.cs || 'Jedna volba' },
      { label: 'Vygeneroval', value: input.generatedBy },
    ],
    3,
  );

  b.cards([
    { label: 'Oprávnění voliči', value: String(t.eligible), hint: `potřebné kvórum ${t.quorum_required}`, tone: 'neutral' },
    { label: 'Hlasy celkem', value: String(t.participation), hint: `${t.ballots} odevzdaných lístků`, tone: 'wheat' },
    { label: 'Usnášeníschopnost', value: t.quorum_met ? 'ANO' : 'NE', hint: 'kvórum splněno' + (t.quorum_met ? '' : ' nebylo'), tone: t.quorum_met ? 'green' : 'neutral' },
  ]);

  b.keyValues([
    { label: 'Hlasovalo (váha)', value: `${t.participation} z ${t.eligible} oprávněných (${t.eligible ? ((t.participation / t.eligible) * 100).toFixed(1) : '0.0'} %)` },
    { label: 'Zdržel/a se', value: String(t.abstained ?? 0) },
    { label: 'Nehlasoval/a', value: String(t.not_voted ?? Math.max(0, t.eligible - t.participation)) },
    { label: 'Kvórum', value: `${t.quorum_required} – ${t.quorum_met ? 'splněno' : 'nesplněno'}` },
  ]);

  b.section('Pravidla hlasování');
  b.keyValues([
    {
      label: 'Kvórum',
      value: v.quorum_type === 'percent' ? `${v.quorum_value} % oprávněných` : v.quorum_type === 'absolute' ? `${v.quorum_value} hlasů` : 'bez kvóra',
    },
    { label: 'Pravidlo přijetí', value: THRESHOLD_LABELS[v.approval_threshold]?.cs || v.approval_threshold },
    {
      label: 'Zastupování',
      value: v.allow_proxy
        ? `povoleno (plnou moc lze udělit nejpozději ${input.proxyRules.deadlineHours} h před začátkem, max. ${input.proxyRules.maxProxies} zastoupených na zmocněnce)`
        : 'nepovoleno',
    },
  ]);

  b.section('Výsledek');
  b.table(
    [
      { header: 'Možnost', width: 3, bold: true },
      { header: v.vote_type === 'ranked' ? 'Body (Borda)' : 'Hlasy', width: 1, align: 'right' },
      { header: 'Podíl', width: 1, align: 'right' },
    ],
    v.options.map((o) => {
      const n = Number(t.counts?.[o.key] || 0);
      return [o.label, String(n), `${t.participation ? ((n / t.participation) * 100).toFixed(1) : '0.0'} %`];
    }),
  );
  const verdict =
    v.approval_threshold === 'plurality'
      ? t.passed && t.leader
        ? `Zvolena možnost: ${optLabel(t.leader)}`
        : 'Výsledek nerozhodnut (rovnost hlasů nebo nesplněné kvórum)'
      : t.passed
        ? `Návrh byl PŘIJAT (${optLabel(v.approval_option_key || 'yes')}).`
        : 'Návrh NEBYL přijat.';
  b.callout(verdict, t.passed ? 'green' : 'red');

  if (v.is_secret) {
    b.section('Anonymní lístky (receipt hashe)', `${input.receipts.length} lístků · ${input.participantsCount} hlasujících`);
    b.paragraph('Lístky nejsou spojeny s voliči. Každý volič si může ověřit svůj receipt hash v tomto seznamu.', { size: 8.5, color: BRAND.muted });
    b.table(
      [
        { header: 'Receipt hash (SHA-256)', width: 3.4 },
        { header: 'Volba', width: 1.4 },
        { header: 'Váha', width: 0.5, align: 'right' },
      ],
      input.receipts.map((r) => [r.hash, r.option, String(r.weight)]),
      { emptyTitle: 'Žádné odevzdané hlasy', size: 7 },
    );
  } else {
  b.section('Jmenovitý záznam hlasů', input.ballots.length ? `${input.ballots.length} lístků` : undefined);
  b.table(
    [
      { header: 'Čas', width: 1.3 },
      { header: 'Volič', width: 1.6, bold: true },
      { header: 'Volba', width: 1.2 },
      { header: 'Váha', width: 0.5, align: 'right' },
      { header: 'Zastupuje', width: 1.6 },
    ],
    input.ballots.map((x) => [dt(x.castAt), x.voterName, x.option, String(x.weight), x.representedNames.join(', ') || '–']),
    { emptyTitle: 'Žádné odevzdané hlasy', size: 8.5 },
  );
  }

  b.section('Plné moci');
  b.table(
    [
      { header: 'Zmocnitel', width: 1.5, bold: true },
      { header: 'Zmocněnec', width: 1.5 },
      { header: 'Udělena', width: 1.2 },
      { header: 'Odvolána', width: 1.2 },
    ],
    input.proxies.map((p) => [p.grantorName, p.proxyName, dt(p.createdAt), p.revokedAt ? dt(p.revokedAt) : '–']),
    { emptyTitle: 'Žádné plné moci', size: 8.5 },
  );

  b.section('Otisk hlasů');
  b.paragraph(`SHA-256: ${input.fingerprint}`, { size: 8, color: BRAND.muted });
  b.gap(6);
  const images = await loadPdfStampImages().catch(() => ({ stamp: null, signature: null }));
  const stamp = await b.embedPng(images.stamp);
  const signature = await b.embedPng(images.signature);
  b.signatureBlock({
    stamp,
    signature,
    code,
    issuedAt,
    leftLabel: 'Ověření protokolu',
    rightLabel: 'Podpis předsedajícího / zapisovatele',
    signer: 'Předsedající · Zapisovatel',
    note: 'Otisk SHA-256 umožňuje ověřit, že záznam hlasů nebyl po vygenerování změněn.',
  });

  return Buffer.from(await b.save({ code, issuedAt, statement: 'Protokol byl vygenerován z hlasovacího systému spolku Pupen; jmenovitý záznam odpovídá uvedenému otisku SHA-256.' }));
}
