import { BrandDocument, documentCode } from '@/lib/pdf/brandLayout';

export type LoanProtocolData = {
  kind: 'handover' | 'return';
  loanId: string;
  itemName: string;
  inventoryNumber: string | null;
  qty: number;
  dateFrom: string;
  dateTo: string;
  purpose: string | null;
  borrower: string;
  giverName: string;
  receiverName: string;
  note: string | null;
  giverSignaturePng: Uint8Array;
  receiverSignaturePng: Uint8Array;
  signedAt: Date;
  stampPng?: Uint8Array | null;
};

const fmt = (v: string | Date) => new Date(v).toLocaleDateString('cs-CZ', { timeZone: 'Europe/Prague' });
const fmtDt = (v: Date) => v.toLocaleString('cs-CZ', { timeZone: 'Europe/Prague' });

/** PDF předávacího / vratného protokolu výpůjčky s vlastnoručními podpisy obou stran (PNG z podpisového padu). */
export async function buildLoanProtocol(d: LoanProtocolData) {
  const handover = d.kind === 'handover';
  const title = handover ? 'Předávací protokol' : 'Protokol o vrácení';
  const b = await BrandDocument.create({ title, subject: `${title} – ${d.itemName}` });
  const code = documentCode(handover ? 'PP' : 'PV', `${d.loanId}|${d.kind}|${d.signedAt.toISOString()}`);

  b.title({ eyebrow: 'Půjčovna vybavení', title, subtitle: handover ? 'Potvrzení o předání vybavení spolku vypůjčiteli.' : 'Potvrzení o vrácení vybavení spolku.' });
  b.metaBox(
    [
      { label: 'Číslo protokolu', value: code },
      { label: 'Datum a čas', value: fmtDt(d.signedAt) },
      { label: 'Vypůjčitel', value: d.borrower },
      { label: 'Výpůjčka od', value: fmt(d.dateFrom) },
      { label: 'Výpůjčka do', value: fmt(d.dateTo) },
      { label: 'Účel', value: d.purpose || '–' },
    ],
    3,
  );
  b.section('Předmět výpůjčky');
  b.table(
    [
      { header: 'Položka', width: 3, bold: true },
      { header: 'Inventární č.', width: 1.4 },
      { header: 'Počet', width: 0.8, align: 'right' },
    ],
    [[d.itemName, d.inventoryNumber || '–', `${d.qty} ks`]],
  );
  if (d.note) {
    b.section(handover ? 'Stav při předání' : 'Stav při vrácení');
    b.paragraph(d.note);
  }
  b.paragraph(
    handover
      ? 'Přebírající potvrzuje převzetí výše uvedeného vybavení v popsaném stavu a zavazuje se jej vrátit v termínu a nepoškozené.'
      : 'Předávající spolku vrací výše uvedené vybavení; přebírající za spolek potvrzuje jeho převzetí v popsaném stavu.',
    { size: 9.5 },
  );
  b.gap(10);

  const [giverSig, receiverSig, stamp] = await Promise.all([b.embedPng(d.giverSignaturePng), b.embedPng(d.receiverSignaturePng), b.embedPng(d.stampPng)]);
  b.signatureBlock({ leftLabel: 'Předávající', rightLabel: 'Přebírající', code: d.giverName, signer: d.receiverName, leftSignature: giverSig, signature: receiverSig, stamp: handover ? stamp : null });
  return b.save({ code, issuedAt: d.signedAt, statement: `${title} výpůjčky vybavení Studentského spolku Pupen, z.s.` });
}
