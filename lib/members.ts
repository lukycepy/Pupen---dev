/**
 * Modul 4: sdílené konstanty a typy Členského portálu (MEM-001/002/008/010/011/012/020).
 * Bez přístupu k DB, používá je server (API, stránky) i klient (formuláře, admin).
 */

/** Klíče modulů Modulu 4 v module_settings (oba výchozí 'hidden', CUST-001). */
export const MEMBER_MODULES = ['members', 'voting'] as const;
export type MemberModule = (typeof MEMBER_MODULES)[number];

export const MEMBER_DOCUMENT_CATEGORIES = ['minutes', 'bylaws', 'finance', 'other'] as const;
export type MemberDocumentCategory = (typeof MEMBER_DOCUMENT_CATEGORIES)[number];

/** MEM-005 / MEM-043: stav členství. Hlasovací právo (`is_member`) má jen stav `member`. */
export const MEMBERSHIP_STATUSES = ['applicant', 'member', 'paused', 'inactive', 'alumni', 'ended'] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];
export const TSHIRT_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL'] as const;
export type TshirtSize = (typeof TSHIRT_SIZES)[number];
export const SKILLS_MAX = 20;
export const SKILL_MAX_LENGTH = 40;
/** MEM-054: aktuální verze stanov, se kterou člen souhlasí (zvyšuje se při změně stanov). */
export const BYLAWS_VERSION = '2026-12';
export const CONSENT_DOCUMENTS = ['bylaws'] as const;

/** Stav členství pro zobrazení: u starších záznamů bez uloženého stavu se odvozuje z `is_member`. */
export function effectiveStatus(row: { membership_status?: string | null; is_member?: boolean | null }): MembershipStatus {
  const s = row.membership_status;
  if (s && (MEMBERSHIP_STATUSES as readonly string[]).includes(s)) return s as MembershipStatus;
  return row.is_member ? 'member' : 'applicant';
}

/** Normalizace dovedností: unikátní, bez prázdných, max 20 položek po 40 znacích. */
export function normalizeSkills(input: unknown): string[] {
  const list = Array.isArray(input) ? input : typeof input === 'string' ? input.split(/[,\n;]/) : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const v = item.trim().replace(/\s+/g, ' ').slice(0, SKILL_MAX_LENGTH);
    const key = v.toLowerCase();
    if (!v || seen.has(key)) continue;
    seen.add(key);
    out.push(v);
    if (out.length >= SKILLS_MAX) break;
  }
  return out;
}

/** Je pozastavení (MEM-043) ještě platné? Bez data konce platí do odvolání. */
export function pauseActive(row: { membership_status?: string | null; paused_until?: string | null }, today = new Date().toISOString().slice(0, 10)): boolean {
  return row.membership_status === 'paused' && (!row.paused_until || row.paused_until >= today);
}

export const MEMBER_LIMITS = { studyProgram: 120, studyYearMin: 1, studyYearMax: 10, phone: 30, position: 80, title: 200 } as const;
export const MEMBER_PHONE_RE = /^\+?[0-9 ()-]{6,30}$/;
export const MEMBER_CARD_TOKEN_RE = /^[A-Za-z0-9_-]{32,80}$/;
/** Cesta souboru v privátním bucketu member-documents (shodná s CHECK v migraci 007). */
export const MEMBER_DOCUMENT_PATH_RE = /^[0-9]{4}\/[0-9a-f-]{36}\.pdf$/;
export const MEMBER_DOCUMENTS_BUCKET = 'member-documents';

/** Členské údaje profilu. Sdílení v adresáři je opt-in (výchozí false, CUST-001/002). */
export type MemberProfile = {
  is_member: boolean;
  member_since: string | null;
  member_position: string | null;
  study_program: string | null;
  study_year: number | null;
  phone: string | null;
  directory_visible: boolean;
  directory_share_email: boolean;
  directory_share_phone: boolean;
  /** MEM-002/013/036/037: doplňující evidence, vyplňuje si člen sám. */
  faculty: string | null;
  dietary: string | null;
  tshirt_size: TshirtSize | null;
  skills: string[];
  membership_status: MembershipStatus;
  paused_until: string | null;
};

export const MEMBER_PROFILE_COLUMNS =
  'is_member, member_since, member_position, study_program, study_year, phone, directory_visible, directory_share_email, directory_share_phone, faculty, dietary, tshirt_size, skills, membership_status, paused_until';

export const EMPTY_MEMBER_PROFILE: MemberProfile = {
  is_member: false,
  member_since: null,
  member_position: null,
  study_program: null,
  study_year: null,
  phone: null,
  directory_visible: false,
  directory_share_email: false,
  directory_share_phone: false,
  faculty: null,
  dietary: null,
  tshirt_size: null,
  skills: [],
  membership_status: 'applicant',
  paused_until: null,
};

export function toMemberProfile(row: Record<string, unknown> | null | undefined): MemberProfile {
  if (!row) return EMPTY_MEMBER_PROFILE;
  const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
  return {
    is_member: row.is_member === true,
    member_since: str(row.member_since),
    member_position: str(row.member_position),
    study_program: str(row.study_program),
    study_year: typeof row.study_year === 'number' ? row.study_year : null,
    phone: str(row.phone),
    directory_visible: row.directory_visible === true,
    directory_share_email: row.directory_share_email === true,
    directory_share_phone: row.directory_share_phone === true,
    faculty: str(row.faculty),
    dietary: str(row.dietary),
    tshirt_size: (TSHIRT_SIZES as readonly string[]).includes(row.tshirt_size as string) ? (row.tshirt_size as TshirtSize) : null,
    skills: normalizeSkills(row.skills),
    membership_status: effectiveStatus(row as { membership_status?: string | null; is_member?: boolean }),
    paused_until: str(row.paused_until),
  };
}

export type MemberDocument = {
  id: string;
  title_cs: string;
  title_en: string;
  category: MemberDocumentCategory;
  file_url: string;
  meeting_date: string | null;
  created_at: string;
};
export const MEMBER_DOCUMENT_COLUMNS = 'id, title_cs, title_en, category, file_url, meeting_date, created_at';

export type DirectoryEntry = {
  id: string;
  full_name: string;
  member_position: string | null;
  study_program: string | null;
  study_year: number | null;
  email: string | null;
  phone: string | null;
  bio?: string | null;
  avatar_path?: string | null;
};

/** Členství, jak ho vidí správce v záložce Uživatelé & role. */
export type AdminMembership = { is_member: boolean; member_since: string | null; member_position: string | null };

export function memberDocumentDownloadPath(id: string): string {
  return `/api/members/documents/${id}/download`;
}

export function memberCardPath(lang: 'cs' | 'en', token: string): string {
  return `/${lang}/clen/overeni/${token}`;
}
