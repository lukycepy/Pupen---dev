/**
 * Modul 4: sdílené konstanty a typy Členského portálu (MEM-001/002/008/010/011/012/020).
 * Bez přístupu k DB, používá je server (API, stránky) i klient (formuláře, admin).
 */

/** Klíče modulů Modulu 4 v module_settings (oba výchozí 'hidden', CUST-001). */
export const MEMBER_MODULES = ['members', 'voting'] as const;
export type MemberModule = (typeof MEMBER_MODULES)[number];

export const MEMBER_DOCUMENT_CATEGORIES = ['minutes', 'bylaws', 'finance', 'other'] as const;
export type MemberDocumentCategory = (typeof MEMBER_DOCUMENT_CATEGORIES)[number];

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
};

export const MEMBER_PROFILE_COLUMNS =
  'is_member, member_since, member_position, study_program, study_year, phone, directory_visible, directory_share_email, directory_share_phone';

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
};

/** Členství, jak ho vidí správce v záložce Uživatelé & role. */
export type AdminMembership = { is_member: boolean; member_since: string | null; member_position: string | null };

export function memberDocumentDownloadPath(id: string): string {
  return `/api/members/documents/${id}/download`;
}

export function memberCardPath(lang: 'cs' | 'en', token: string): string {
  return `/${lang}/clen/overeni/${token}`;
}
