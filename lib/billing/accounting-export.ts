import { buildCsv } from '@/lib/csv';
import { ORG } from '@/lib/pdf/brandLayout';

/** Jeden účetní doklad (faktura členovi nebo objednávka z e-shopu/pokladny). */
export type AccountingDoc = {
  number: string;
  source: 'invoice' | 'merch';
  issuedAt: string;
  dueAt: string | null;
  paidAt: string | null;
  vs: string | null;
  amount: number;
  currency: string;
  description: string;
  partnerName: string | null;
  partnerIco: string | null;
  partnerDic: string | null;
  partnerAddress: string | null;
  paymentStatus: 'paid' | 'unpaid' | 'cancelled';
  paymentMethod: string | null;
};

type InvoiceRow = {
  id: string; status: string; number_series: string | null; number_year: number | null; number: number | null; issued_at: string | null; created_at: string;
  due_at: string | null; paid_at: string | null; currency: string | null; total: number | null; vs: string | null; note: string | null;
  billing_name: string | null; billing_address: string | null; billing_ico: string | null; billing_dic: string | null;
};
type MerchRow = {
  id: string; created_at: string; customer_name: string; total_czk: number; variable_symbol: string; status: string; paid_at: string | null;
  payment_method: string | null; voucher_czk?: number | null; discount_czk?: number | null;
};

export function invoiceNumber(r: Pick<InvoiceRow, 'number_series' | 'number_year' | 'number' | 'id'>) {
  if (r.number == null) return `F-${r.id.slice(0, 8)}`;
  return `${r.number_series || 'F'}${r.number_year || ''}${String(r.number).padStart(4, '0')}`;
}

export function invoiceToDoc(r: InvoiceRow): AccountingDoc {
  const cancelled = /cancel|void|storno/i.test(r.status);
  return {
    number: invoiceNumber(r),
    source: 'invoice',
    issuedAt: r.issued_at || r.created_at,
    dueAt: r.due_at,
    paidAt: r.paid_at,
    vs: r.vs,
    amount: Number(r.total || 0),
    currency: r.currency || 'CZK',
    description: r.note || 'Faktura',
    partnerName: r.billing_name,
    partnerIco: r.billing_ico,
    partnerDic: r.billing_dic,
    partnerAddress: r.billing_address,
    paymentStatus: cancelled ? 'cancelled' : r.paid_at || r.status === 'paid' ? 'paid' : 'unpaid',
    paymentMethod: 'bank_transfer',
  };
}

export function merchToDoc(r: MerchRow): AccountingDoc {
  const paid = ['paid', 'ready_for_pickup', 'picked_up'].includes(r.status);
  const extras = [Number(r.discount_czk || 0) > 0 ? `sleva ${r.discount_czk} Kč` : '', Number(r.voucher_czk || 0) > 0 ? `poukaz ${r.voucher_czk} Kč` : ''].filter(Boolean).join(', ');
  return {
    number: `MO-${r.variable_symbol}`,
    source: 'merch',
    issuedAt: r.created_at,
    dueAt: null,
    paidAt: r.paid_at,
    vs: r.variable_symbol,
    amount: Number(r.total_czk || 0),
    currency: 'CZK',
    description: `Prodej merche${r.payment_method && r.payment_method !== 'bank_transfer' ? ' (pokladna)' : ''}${extras ? ` – ${extras}` : ''}`,
    partnerName: r.customer_name,
    partnerIco: null,
    partnerDic: null,
    partnerAddress: null,
    paymentStatus: r.status === 'cancelled' ? 'cancelled' : paid ? 'paid' : 'unpaid',
    paymentMethod: r.payment_method,
  };
}

const czDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('cs-CZ', { timeZone: 'Europe/Prague' }) : '');
const isoDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Europe/Prague' }) : '');
const czAmount = (n: number) => n.toFixed(2).replace('.', ',');
const STATUS_CS: Record<AccountingDoc['paymentStatus'], string> = { paid: 'uhrazeno', unpaid: 'neuhrazeno', cancelled: 'stornováno' };

/** CSV pro české účetní programy: středník, desetinná čárka, datum d. m. rrrr, UTF-8 s BOM. */
export function buildAccountingCsv(docs: AccountingDoc[]) {
  return buildCsv([
    ['Doklad', 'Zdroj', 'Datum vystavení', 'Datum splatnosti', 'Datum úhrady', 'VS', 'Částka', 'Měna', 'Popis', 'Odběratel', 'IČO', 'DIČ', 'Stav platby', 'Forma úhrady'],
    ...docs.map((d) => [
      d.number, d.source === 'invoice' ? 'faktura' : 'e-shop', czDate(d.issuedAt), czDate(d.dueAt), czDate(d.paidAt), d.vs || '', czAmount(d.amount), d.currency, d.description,
      d.partnerName || '', d.partnerIco || '', d.partnerDic || '', STATUS_CS[d.paymentStatus], d.paymentMethod === 'cash' ? 'hotově' : d.paymentMethod === 'qr_pos' ? 'QR platba' : 'převodem',
    ]),
  ]);
}

const xml = (s: unknown) =>
  String(s ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/**
 * Základní import pro Pohodu (dataPack verze 2.0, vydané faktury / pohledávky). Neplátce DPH –
 * částky jsou bez rozpisu sazeb (homeCurrency/priceNone). Stornované doklady se neexportují.
 */
export function buildPohodaXml(docs: AccountingDoc[], opts: { ico?: string; note?: string } = {}) {
  const ico = opts.ico || ORG.ico;
  const items = docs
    .filter((d) => d.paymentStatus !== 'cancelled')
    .map(
      (d, i) => `  <dat:dataPackItem id="${xml(d.number)}-${i + 1}" version="2.0">
    <inv:invoice version="2.0">
      <inv:invoiceHeader>
        <inv:invoiceType>${d.source === 'invoice' ? 'issuedInvoice' : 'receivable'}</inv:invoiceType>
        <inv:number><typ:numberRequested>${xml(d.number)}</typ:numberRequested></inv:number>
        <inv:symVar>${xml(d.vs || '')}</inv:symVar>
        <inv:date>${isoDate(d.issuedAt)}</inv:date>
        <inv:dateTax>${isoDate(d.issuedAt)}</inv:dateTax>
        ${d.dueAt ? `<inv:dateDue>${isoDate(d.dueAt)}</inv:dateDue>` : ''}
        <inv:text>${xml(d.description).slice(0, 240)}</inv:text>
        <inv:partnerIdentity><typ:address>
          <typ:name>${xml(d.partnerName || 'Konečný zákazník')}</typ:name>
          ${d.partnerIco ? `<typ:ico>${xml(d.partnerIco)}</typ:ico>` : ''}
          ${d.partnerDic ? `<typ:dic>${xml(d.partnerDic)}</typ:dic>` : ''}
        </typ:address></inv:partnerIdentity>
        <inv:paymentType><typ:paymentType>${d.paymentMethod === 'cash' ? 'cash' : 'draft'}</typ:paymentType></inv:paymentType>
        <inv:note>${xml(`Stav: ${STATUS_CS[d.paymentStatus]}${d.paidAt ? `, uhrazeno ${czDate(d.paidAt)}` : ''}`)}</inv:note>
      </inv:invoiceHeader>
      <inv:invoiceSummary>
        <inv:roundingDocument>none</inv:roundingDocument>
        ${d.currency === 'CZK'
          ? `<inv:homeCurrency><typ:priceNone>${d.amount.toFixed(2)}</typ:priceNone></inv:homeCurrency>`
          : `<inv:foreignCurrency><typ:currency><typ:ids>${xml(d.currency)}</typ:ids></typ:currency><typ:priceSum>${d.amount.toFixed(2)}</typ:priceSum></inv:foreignCurrency>`}
      </inv:invoiceSummary>
    </inv:invoice>
  </dat:dataPackItem>`,
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<dat:dataPack id="pupen-${Date.now()}" ico="${xml(ico)}" application="Pupen" version="2.0" note="${xml(opts.note || 'Export z Pupen Control')}"
  xmlns:dat="http://www.stormware.cz/schema/version_2/data.xsd"
  xmlns:inv="http://www.stormware.cz/schema/version_2/invoice.xsd"
  xmlns:typ="http://www.stormware.cz/schema/version_2/type.xsd">
${items}
</dat:dataPack>
`;
}

export function summarizeDocs(docs: AccountingDoc[]) {
  const sum = (f: (d: AccountingDoc) => boolean) => docs.filter(f).reduce((s, d) => s + d.amount, 0);
  return {
    count: docs.length,
    total: sum((d) => d.paymentStatus !== 'cancelled'),
    paid: sum((d) => d.paymentStatus === 'paid'),
    unpaid: sum((d) => d.paymentStatus === 'unpaid'),
  };
}
