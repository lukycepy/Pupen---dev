/** Registr účelů zpracování (SEC-012). */
export const LEGAL_BASES = ['consent', 'contract', 'legal_obligation', 'vital_interest', 'public_task', 'legitimate_interest'] as const;
export type LegalBasis = (typeof LEGAL_BASES)[number];
export type ProcessingPurpose = {
  key: string;
  name_cs: string;
  name_en: string;
  legal_basis: LegalBasis;
  data_categories: string;
  recipients: string;
  retention: string;
  consent_type: string | null;
  is_public: boolean;
  version: number;
  updated_at: string;
};
export const PURPOSE_COLUMNS = 'key, name_cs, name_en, legal_basis, data_categories, recipients, retention, consent_type, is_public, version, updated_at';
