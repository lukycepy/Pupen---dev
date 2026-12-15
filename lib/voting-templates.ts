import { newOptionId, type QuestionType, type VotingOption } from '@/lib/voting';

/**
 * Šablony hlasování (VOT-038): předvyplní bod podle typické situace spolku. Texty jsou obsah (CZ i EN), který
 * správce před uložením upraví; názvy šablon ve výběru jsou ve slovníku.
 */
export const VOTING_TEMPLATE_KEYS = ['accept_member', 'approve_expense', 'bylaws_change', 'committee_election'] as const;
export type VotingTemplateKey = (typeof VOTING_TEMPLATE_KEYS)[number];

export type VotingTemplate = {
  question_type: QuestionType;
  is_secret: boolean;
  max_choices: number;
  title_cs: string;
  title_en: string;
  description_cs: string;
  description_en: string;
  /** Počet prázdných možností u výběru; texty doplní správce (jména kandidátů). */
  optionCount: number;
};

export const VOTING_TEMPLATES: Record<VotingTemplateKey, VotingTemplate> = {
  accept_member: {
    question_type: 'yes_no_abstain',
    is_secret: true,
    max_choices: 1,
    title_cs: 'Přijetí nového člena: [jméno]',
    title_en: 'Admission of a new member: [name]',
    description_cs: 'Hlasujeme o přijetí uchazeče do spolku podle stanov. K přijetí je potřeba nadpoloviční většina odevzdaných hlasů.',
    description_en: 'We vote on admitting the applicant to the association under the bylaws. A majority of the votes cast is required.',
    optionCount: 0,
  },
  approve_expense: {
    question_type: 'yes_no_abstain',
    is_secret: false,
    max_choices: 1,
    title_cs: 'Schválení výdaje: [účel] ([částka] Kč)',
    title_en: 'Approval of an expense: [purpose] (CZK [amount])',
    description_cs: 'Návrh na schválení výdaje z rozpočtu spolku. Připojte rozpis nákladů jako přílohu bodu. Hlasování je jmenovité, výsledek se zapíše do zápisu.',
    description_en: 'A proposal to approve an expense from the association budget. Attach the cost breakdown to this item. The vote is by name and recorded in the minutes.',
    optionCount: 0,
  },
  bylaws_change: {
    question_type: 'yes_no_abstain',
    is_secret: false,
    max_choices: 1,
    title_cs: 'Změna stanov: [článek]',
    title_en: 'Bylaws amendment: [article]',
    description_cs: 'Návrh změny stanov. Přesné znění změny připojte jako přílohu. Zkontrolujte, zda stanovy pro přijetí změny vyžadují vyšší kvórum než běžná většina.',
    description_en: 'A proposed amendment of the bylaws. Attach the exact wording. Check whether the bylaws require a higher quorum than a simple majority.',
    optionCount: 0,
  },
  committee_election: {
    question_type: 'single_choice',
    is_secret: true,
    max_choices: 1,
    title_cs: 'Volba do výboru: [funkce]',
    title_en: 'Committee election: [position]',
    description_cs: 'Tajná volba. Každý člen má jeden hlas, zvolen je kandidát s nejvíce hlasy. Při rovnosti rozhodne předseda dle stanov.',
    description_en: 'A secret ballot. Each member has one vote and the candidate with the most votes is elected. In a tie the chair decides under the bylaws.',
    optionCount: 3,
  },
};

/** Předvyplněná pole bodu ze šablony (id možností se generují nově). */
export function applyVotingTemplate(key: VotingTemplateKey): Omit<VotingTemplate, 'optionCount'> & { options: VotingOption[] } {
  const { optionCount, ...rest } = VOTING_TEMPLATES[key];
  return { ...rest, options: Array.from({ length: optionCount }, () => ({ id: newOptionId(), label_cs: '', label_en: '' })) };
}
