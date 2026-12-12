import type { Attachment } from 'nodemailer/lib/mailer';
import { getServerSupabase } from '@/lib/supabase-server';
import { BRAND, BrandDocument, MARGIN, documentCode, drawSafeText } from '@/lib/pdf/brandLayout';
import { getPublicBaseUrl } from '@/lib/public-base-url';

export const GUARDIAN_CONSENT_BUCKET = 'guardian_consents';

type RsvpAttendee = {
  name?: string | null;
  birth_date?: string | null;
};

type EventData = {
  id?: string | null;
  title?: string | null;
  title_en?: string | null;
  date?: string | null;
  location?: string | null;
};

type RsvpData = {
  id?: string | null;
  name?: string | null;
  email?: string | null;
  attendees?: unknown;
  guardian_consent_document_bucket?: string | null;
  guardian_consent_document_path?: string | null;
};

function cleanText(input: unknown, fallback = '') {
  const s = String(input ?? '').replace(/\u0000/g, '').trim();
  if (!s) return fallback;
  return s.replace(/\s+/g, ' ').trim();
}

function asciiFallbackText(input: unknown, fallback = '') {
  const s = String(input ?? '').trim();
  if (!s) return fallback;
  return s
    .replace(/\u2022/g, '-')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9\s.,@:+\\/-_()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatDateLocale(input: unknown, locale: 'cs' | 'en' = 'cs') {
  const value = String(input || '').trim();
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(locale === 'en' ? 'en-US' : 'cs-CZ');
}

function calculateAgeAtDate(birthDate: string, targetDate?: string | null) {
  const birth = new Date(`${birthDate}T00:00:00Z`);
  const target = targetDate ? new Date(targetDate) : new Date();
  if (!Number.isFinite(birth.getTime()) || !Number.isFinite(target.getTime())) return null;
  let age = target.getUTCFullYear() - birth.getUTCFullYear();
  const monthDelta = target.getUTCMonth() - birth.getUTCMonth();
  const dayDelta = target.getUTCDate() - birth.getUTCDate();
  if (monthDelta < 0 || (monthDelta === 0 && dayDelta < 0)) age -= 1;
  return age;
}

export function getMinorAttendees(attendees: unknown, eventDate?: string | null) {
  const items = Array.isArray(attendees) ? (attendees as RsvpAttendee[]) : [];
  return items
    .map((attendee) => {
      const birthDate = cleanText(attendee?.birth_date, '');
      if (!birthDate) return null;
      const age = calculateAgeAtDate(birthDate, eventDate);
      if (age == null || age >= 18) return null;
      return {
        name: cleanText(attendee?.name, ''),
        birthDate,
        age,
      };
    })
    .filter(Boolean) as Array<{ name: string; birthDate: string; age: number }>;
}

export function buildGuardianConsentUrls(token: string, lang: 'cs' | 'en' = 'cs') {
  const baseUrl = getPublicBaseUrl();
  return {
    downloadUrl: `${baseUrl}/api/rsvp/guardian-consent?token=${encodeURIComponent(token)}&lang=${encodeURIComponent(lang)}`,
    uploadUrl: `${baseUrl}/${lang}/souhlas/${encodeURIComponent(token)}`,
  };
}

function fileNameBase(input: { eventTitle?: string; rsvpId?: string }) {
  const title = cleanText(input.eventTitle, 'souhlas-zakonneho-zastupce')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `${title || 'souhlas-zakonneho-zastupce'}-${String(input.rsvpId || 'rsvp').slice(0, 12)}`;
}

export function formatGuardianConsentFileName(input: { eventTitle?: string; rsvpId?: string }) {
  const base = fileNameBase(input);
  return {
    utf8: `${base}.pdf`,
    ascii: `${asciiFallbackText(base, 'guardian-consent')}.pdf`,
  };
}

export async function buildGuardianConsentPdfBytes(input: {
  event: EventData;
  rsvp: RsvpData;
  minors: Array<{ name: string; birthDate: string; age: number }>;
  lang?: 'cs' | 'en';
}) {
  const lang = input.lang === 'en' ? 'en' : 'cs';
  const en = lang === 'en';
  const b = await BrandDocument.create({ title: en ? 'Guardian consent' : 'Souhlas zákonného zástupce', lang });
  const issuedAt = new Date();
  const code = documentCode('SZ', `${input.rsvp.id || ''}|${input.event.id || ''}`);

  b.title({
    eyebrow: en ? 'Guardian consent' : 'Souhlas zákonného zástupce',
    title: en ? 'Consent for participation of a minor' : 'Souhlas s účastí nezletilého',
    subtitle: en ? 'Consent for participation of a minor in an event of the Pupen student association.' : 'Souhlas s účastí nezletilého účastníka na akci studentského spolku Pupen.',
  });
  b.metaBox(
    [
      { label: en ? 'Event' : 'Akce', value: cleanText(en ? input.event.title_en || input.event.title : input.event.title, '-') },
      { label: en ? 'Event date' : 'Datum akce', value: formatDateLocale(input.event.date, lang) || '-' },
      { label: en ? 'Location' : 'Místo', value: cleanText(input.event.location, '-') },
      { label: en ? 'Registration contact' : 'Kontakt registrace', value: cleanText(`${input.rsvp.name || ''} ${input.rsvp.email ? `(${input.rsvp.email})` : ''}`, '-') },
      { label: en ? 'Document code' : 'Kód dokumentu', value: code },
    ],
    2,
  );

  b.section(en ? 'Minor participants' : 'Nezletilí účastníci');
  b.table(
    [
      { header: '#', width: 0.4 },
      { header: en ? 'Name' : 'Jméno a příjmení', width: 2.6, bold: true },
      { header: en ? 'Date of birth' : 'Datum narození', width: 1.3 },
      { header: en ? 'Age' : 'Věk', width: 0.8, align: 'right' },
    ],
    input.minors.map((m, i) => [String(i + 1), cleanText(m.name, '-'), m.birthDate ? formatDateLocale(m.birthDate, lang) : '-', m.age >= 0 ? String(m.age) : '-']),
  );

  b.section(en ? 'Guardian details' : 'Údaje zákonného zástupce');
  for (const label of en ? ['Guardian name', 'Phone / email', 'Date and place'] : ['Jméno a příjmení', 'Telefon / e-mail', 'Datum a místo']) {
    b.ensure(30);
    drawSafeText(b.page, b.fontBold, label, { x: MARGIN, y: b.y, size: 9, color: BRAND.muted });
    b.page.drawLine({ start: { x: MARGIN + 150, y: b.y - 2 }, end: { x: MARGIN + b.contentWidth, y: b.y - 2 }, thickness: 0.8, color: BRAND.muted, dashArray: [2, 2] });
    b.y -= 30;
  }
  b.gap(4);
  b.callout(
    en
      ? 'I confirm that I am the legal guardian of the minor participant(s) listed above and I agree to their participation in the event.'
      : 'Potvrzuji, že jsem zákonným zástupcem výše uvedených nezletilých účastníků a souhlasím s jejich účastí na akci.',
    'wheat',
  );
  b.signatureBlock({
    code,
    issuedAt,
    rightLabel: en ? 'Signature of guardian' : 'Podpis zákonného zástupce',
    signer: en ? 'Legal guardian' : 'Zákonný zástupce',
    note: en ? 'Please bring the signed form to the event registration desk.' : 'Podepsaný formulář prosím odevzdejte při registraci na akci.',
  });

  return Buffer.from(await b.save({ code, issuedAt }));
}

export async function ensureGuardianConsentPdf(input: {
  event: EventData;
  rsvp: RsvpData & { qr_token?: string | null; qr_code?: string | null };
  minors: Array<{ name: string; birthDate: string; age: number }>;
  lang?: 'cs' | 'en';
}) {
  const lang = input.lang === 'en' ? 'en' : 'cs';
  if (!input.minors.length || !input.rsvp.id) {
    return { required: false as const, uploaded: false as const, attachment: null as Attachment | null, downloadUrl: '', uploadUrl: '' };
  }

  const supabase = getServerSupabase();
  const existingBucket = cleanText(input.rsvp.guardian_consent_document_bucket, '');
  const existingPath = cleanText(input.rsvp.guardian_consent_document_path, '');
  let pdfBytes: Buffer | null = null;
  const bucket = existingBucket || GUARDIAN_CONSENT_BUCKET;
  let path = existingPath;

  if (bucket && path) {
    try {
      const download = await supabase.storage.from(bucket).download(path);
      if (!download.error) {
        const ab = await download.data.arrayBuffer();
        pdfBytes = Buffer.from(ab);
      }
    } catch {}
  }

  if (!pdfBytes) {
    pdfBytes = await buildGuardianConsentPdfBytes(input);
    path = path || `generated/${input.rsvp.id}/${lang}/${fileNameBase({ eventTitle: input.event.title || '', rsvpId: input.rsvp.id })}.pdf`;
    await supabase.storage.from(bucket).upload(path, pdfBytes, { contentType: 'application/pdf', upsert: true });
    try {
      await supabase
        .from('rsvp')
        .update({
          has_minor_attendee: true,
          guardian_consent_required: true,
          guardian_consent_generated_at: new Date().toISOString(),
          guardian_consent_status: 'generated',
          guardian_consent_document_bucket: bucket,
          guardian_consent_document_path: path,
        })
        .eq('id', String(input.rsvp.id));
    } catch {}
  }

  const token = cleanText(input.rsvp.qr_token || input.rsvp.qr_code, '');
  const urls = token ? buildGuardianConsentUrls(token, lang) : { downloadUrl: '', uploadUrl: '' };
  const names = formatGuardianConsentFileName({ eventTitle: input.event.title || '', rsvpId: input.rsvp.id });

  return {
    required: true as const,
    uploaded: false as const,
    bucket,
    path,
    attachment: {
      filename: names.utf8,
      content: pdfBytes,
      contentType: 'application/pdf',
    } as Attachment,
    downloadUrl: urls.downloadUrl,
    uploadUrl: urls.uploadUrl,
  };
}
