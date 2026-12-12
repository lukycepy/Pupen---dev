import { type PDFDocument, type PDFImage } from 'pdf-lib';
import { BRAND, BrandDocument, MARGIN, documentCode, drawRoundedRect, drawSafeText } from '@/lib/pdf/brandLayout';
import { formatDatePrague } from '@/lib/time/prague';

interface ApplicationPdfRow {
  first_name?: string | null;
  last_name?: string | null;
  full_name?: string | null;
  name?: string | null;
  created_at?: string | null;
  submitted_on?: string | null;
  decision_membership_type?: string | null;
  membership_type?: string | null;
  gdpr_consent?: boolean | null;
  email?: string | null;
  phone?: string | null;
  university_email?: string | null;
  field_of_study?: string | null;
  study_year?: string | null;
  address?: string | null;
  status?: string | null;
  decided_at?: string | null;
  decided_by_email?: string | null;
  rejection_reason?: string | null;
  decision_reason?: string | null;
  applicant_signature?: string | null;
  signature_data_url?: string | null;
  chairwoman_signature?: string | null;
  admin_signature_data_url?: string | null;
}

function cleanText(input: unknown, fallback = '-') {
  const s = String(input ?? '').replace(/\u0000/g, '').trim();
  if (!s) return fallback;
  return s.replace(/\s+/g, ' ').trim();
}

function labelMembershipType(input: unknown) {
  const v = String(input || '').trim().toLowerCase();
  if (v === 'external') return 'Externí';
  if (v === 'regular') return 'Řádné';
  return cleanText(input, '-');
}

function labelStatus(input: unknown) {
  const v = String(input || '').trim().toLowerCase();
  if (v === 'approved') return 'Schváleno';
  if (v === 'rejected') return 'Zamítnuto';
  if (v === 'pending') return 'Čeká';
  return cleanText(input, '-');
}

function formatDateCs(input: unknown) {
  return formatDatePrague(input, 'cs');
}

async function embedDataUrlImage(pdf: PDFDocument, dataUrl: string) {
  const s = String(dataUrl || '');
  const m = s.match(/^data:(image\/(png|jpeg|jpg));base64,(.*)$/i);
  if (!m) return null;
  const mime = String(m[1] || '').toLowerCase();
  const b64 = String(m[3] || '');
  const bytes = Uint8Array.from(Buffer.from(b64, 'base64'));
  if (mime.includes('png')) return pdf.embedPng(bytes);
  return pdf.embedJpg(bytes);
}

export async function buildApplicationPdfBytes(app: ApplicationPdfRow) {
  const firstName = cleanText(app?.first_name || '', '');
  const lastName = cleanText(app?.last_name || '', '');
  const fullName = cleanText(`${firstName} ${lastName}`.trim() || app?.name || '', '-');
  const submittedAt = app?.created_at || app?.submitted_on || '';
  const membershipType = labelMembershipType(app?.decision_membership_type || app?.membership_type);
  const gdprConsent = app?.gdpr_consent === true ? 'Ano' : app?.gdpr_consent === false ? 'Ne' : '-';
  const b = await BrandDocument.create({ title: `Přihláška do spolku – ${fullName}` });
  const code = documentCode('PR', `${fullName}|${String(submittedAt)}|${String(app?.email || '')}`);

  b.title({ eyebrow: 'Přihláška', title: 'Přihláška do studentského spolku', subtitle: `${fullName} · ${labelStatus(app?.status)}` });
  b.metaBox(
    [
      { label: 'Kód přihlášky', value: code },
      { label: 'Datum podání', value: formatDateCs(submittedAt) || '-' },
      { label: 'Typ členství', value: membershipType },
      { label: 'Žadatel', value: fullName },
      { label: 'Status', value: labelStatus(app?.status) },
      { label: 'Rozhodnuto', value: app?.decided_at ? formatDateCs(app.decided_at) || '-' : '–' },
    ],
    3,
  );

  b.section('Osobní údaje');
  b.keyValues([
    { label: 'Jméno a příjmení', value: fullName },
    { label: 'E-mail', value: cleanText(app?.email, '-') },
    { label: 'Telefon', value: cleanText(app?.phone, '-') },
    { label: 'Adresa bydliště', value: cleanText(app?.address, '-') },
    { label: 'GDPR souhlas', value: gdprConsent },
  ]);

  if (String(app?.membership_type || '').trim().toLowerCase() !== 'external') {
    const study = [
      { label: 'Univerzitní e-mail', value: cleanText(app?.university_email, '') },
      { label: 'Obor', value: cleanText(app?.field_of_study, '') },
      { label: 'Ročník', value: cleanText(app?.study_year, '') },
    ].filter((r) => r.value);
    if (study.length) {
      b.section('Studium');
      b.keyValues(study);
    }
  }

  const decision = [
    { label: 'Status', value: labelStatus(app?.status) },
    { label: 'Rozhodnuto', value: app?.decided_at ? formatDateCs(app.decided_at) || '-' : '' },
    { label: 'Rozhodl jménem', value: cleanText(app?.decided_by_email, '') },
    { label: 'Důvod', value: String(app?.status || '') === 'rejected' ? cleanText(app?.rejection_reason || app?.decision_reason, '') : '' },
  ].filter((r) => r.value);
  b.section('Stav přihlášky');
  b.keyValues(decision);

  const sigs: Array<{ label: string; dataUrl: string }> = [
    { label: 'Podpis žadatele', dataUrl: String(app?.applicant_signature || app?.signature_data_url || '').trim() },
    { label: 'Podpis za spolek', dataUrl: String(app?.chairwoman_signature || app?.admin_signature_data_url || '').trim() },
  ];
  const embedded: Array<{ label: string; img: PDFImage | null }> = [];
  for (const s of sigs) {
    let img: PDFImage | null = null;
    if (s.dataUrl) {
      try {
        img = await embedDataUrlImage(b.doc, s.dataUrl);
      } catch {
        img = null;
      }
    }
    embedded.push({ label: s.label, img });
  }
  b.section('Podpisy');
  const boxH = 96;
  b.ensure(boxH + 10);
  const half = (b.contentWidth - 14) / 2;
  embedded.forEach((s, i) => {
    const x = MARGIN + i * (half + 14);
    drawRoundedRect(b.page, { x, y: b.y - boxH, width: half, height: boxH, radius: 10, color: BRAND.white, borderColor: BRAND.line });
    drawSafeText(b.page, b.fontBold, s.label.toUpperCase(), { x: x + 12, y: b.y - 16, size: 7, color: BRAND.muted });
    if (s.img) {
      const maxW = half - 24;
      const maxH = boxH - 34;
      const k = Math.min(maxW / s.img.width, maxH / s.img.height);
      b.page.drawImage(s.img, { x: x + 12, y: b.y - boxH + 8, width: s.img.width * k, height: s.img.height * k });
    } else {
      b.page.drawLine({ start: { x: x + 12, y: b.y - boxH + 22 }, end: { x: x + half - 12, y: b.y - boxH + 22 }, thickness: 0.8, color: BRAND.muted, dashArray: [2, 2] });
    }
  });
  b.y -= boxH + 16;
  b.paragraph('V Praze, v sídle spolku Studentský spolek Pupen, z.s.', { size: 8.5, color: BRAND.muted });

  return Buffer.from(await b.save({ code, issuedAt: submittedAt ? String(submittedAt) : new Date() }));
}
