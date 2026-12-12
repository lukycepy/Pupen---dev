import { BrandDocument, documentCode } from '@/lib/pdf/brandLayout';

export type CertificateData = {
  fullName: string;
  memberNo: string | null;
  memberSince: string | null;
  projects: Array<{ title: string; role: string }>;
  shifts: Array<{ title: string; event: string; date: string; hours: number }>;
  totalHours: number;
  issuedAt: Date;
  /** PNG razítka a podpisu (jen při zapnutém „Přiložit razítko a podpis“). */
  stampPng?: Uint8Array | null;
  signaturePng?: Uint8Array | null;
};

const fmtDate = (v: string | Date | null) => (v ? new Date(v).toLocaleDateString('cs-CZ', { timeZone: 'Europe/Prague' }) : '–');
const fmtHours = (h: number) => h.toLocaleString('cs-CZ', { maximumFractionDigits: 1 });
const MAX_SHIFTS = 150;

/** PDF potvrzení o dobrovolnické a spolkové činnosti člena (brandová šablona). */
export async function buildExperienceCertificate(d: CertificateData) {
  const b = await BrandDocument.create({ title: 'Potvrzení o činnosti ve spolku', subject: `Potvrzení o činnosti – ${d.fullName}` });
  const code = documentCode('PC', `${d.fullName}|${d.memberNo || ''}|${d.issuedAt.toISOString().slice(0, 10)}|${d.totalHours}|${d.shifts.length}`);

  const shiftDates = d.shifts.map((s) => Date.parse(s.date)).filter(Number.isFinite);
  const period = shiftDates.length
    ? `${fmtDate(new Date(Math.min(...shiftDates)))} – ${fmtDate(new Date(Math.max(...shiftDates)))}`
    : d.memberSince
      ? `od ${fmtDate(d.memberSince)}`
      : '';

  b.title({
    eyebrow: 'Oficiální potvrzení',
    title: 'Potvrzení o činnosti ve spolku',
    subtitle: 'Přehled spolkové a dobrovolnické činnosti člena vygenerovaný z evidence spolku.',
  });
  b.metaBox(
    [
      { label: 'Číslo dokumentu', value: code },
      { label: 'Datum vystavení', value: fmtDate(d.issuedAt) },
      { label: 'Člen', value: d.fullName },
      { label: 'Členské číslo', value: d.memberNo || '–' },
      { label: 'Členem od', value: d.memberSince ? fmtDate(d.memberSince) : '–' },
      { label: 'Sledované období', value: period || '–' },
    ],
    3,
  );

  b.paragraph(
    `Studentský spolek Pupen, z.s. potvrzuje, že ${d.fullName}${d.memberNo ? ` (členské číslo ${d.memberNo})` : ''} je členem spolku${
      d.memberSince ? ` od ${fmtDate(d.memberSince)}` : ''
    } a aktivně se podílí na jeho činnosti v rozsahu uvedeném níže.`,
  );
  b.gap(8);

  b.cards([
    { label: 'Status členství', value: 'Aktivní člen', hint: d.memberSince ? `od ${fmtDate(d.memberSince)}` : 'evidován ve spolku', tone: 'green' },
    { label: 'Zapojení v projektech', value: String(d.projects.length), hint: d.projects.length === 1 ? 'projekt' : d.projects.length >= 2 && d.projects.length <= 4 ? 'projekty' : 'projektů', tone: 'wheat' },
    { label: 'Odpracováno', value: `${fmtHours(d.totalHours)} h`, hint: `${d.shifts.length} dobrovolnických směn`, tone: 'neutral' },
  ]);

  b.section('Zapojení v projektech', d.projects.length ? `${d.projects.length} celkem` : undefined);
  b.table(
    [
      { header: 'Projekt', width: 3, bold: true },
      { header: 'Role', width: 1.4 },
    ],
    d.projects.map((p) => [p.title, p.role]),
    { emptyTitle: 'Bez evidovaných projektů', emptyHint: 'Účast v projektech se doplní po schválení vedoucím projektu.' },
  );

  b.section('Absolvované dobrovolnické směny', d.shifts.length ? `${fmtHours(d.totalHours)} h celkem` : undefined);
  b.table(
    [
      { header: 'Datum', width: 1 },
      { header: 'Akce', width: 2.2, bold: true },
      { header: 'Směna', width: 2 },
      { header: 'Hodiny', width: 0.8, align: 'right' },
    ],
    d.shifts.slice(0, MAX_SHIFTS).map((s) => [fmtDate(s.date), s.event || '–', s.title, fmtHours(s.hours)]),
    { emptyTitle: 'Zatím bez odpracovaných směn', emptyHint: 'Směny se do potvrzení propisují po jejich potvrzení koordinátorem.' },
  );
  if (d.shifts.length > MAX_SHIFTS) b.paragraph(`Výpis je zkrácen; dalších ${d.shifts.length - MAX_SHIFTS} směn je vedeno v evidenci spolku.`, { size: 8.5 });

  b.gap(4);
  const [stamp, signature] = await Promise.all([b.embedPng(d.stampPng), b.embedPng(d.signaturePng)]);
  const signed = !!(stamp || signature);
  b.signatureBlock({
    code,
    issuedAt: d.issuedAt,
    stamp,
    signature,
    note: signed
      ? 'Potvrzení bylo vygenerováno z evidence spolku a opatřeno razítkem a podpisem statutárního orgánu. Pravost lze ověřit na info@pupen.org.'
      : 'Potvrzení bylo vygenerováno automaticky z evidence spolku a je platné i bez podpisu. Pravost lze ověřit na info@pupen.org.',
  });

  return b.save({
    code,
    issuedAt: d.issuedAt,
    statement: signed
      ? 'Potvrzení vydává Studentský spolek Pupen, z.s. na základě vlastní evidence.'
      : 'Potvrzení vydává Studentský spolek Pupen, z.s. na základě vlastní evidence; je platné bez podpisu a razítka.',
  });
}
