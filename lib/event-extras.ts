import { isFuture } from '@/lib/content';

/** Doplňky akcí z `event_extras` (WEB-024, EVT-044/046/047). Čisté funkce a typy, bez DB. */
export type EventExtras = {
  recap_cs: string;
  recap_en: string;
  attendees: number | null;
  questions_enabled: boolean;
  guest_name: string;
  certificate_enabled: boolean;
  transfer_enabled: boolean;
};

export const EXTRAS_COLUMNS = 'recap_cs, recap_en, attendees, questions_enabled, guest_name, certificate_enabled, transfer_enabled';

export const DEFAULT_EXTRAS: EventExtras = {
  recap_cs: '',
  recap_en: '',
  attendees: null,
  questions_enabled: false,
  guest_name: '',
  certificate_enabled: false,
  transfer_enabled: false,
};

export function parseExtras(row: unknown): EventExtras {
  const o = row && typeof row === 'object' ? (row as Record<string, unknown>) : {};
  return {
    recap_cs: typeof o.recap_cs === 'string' ? o.recap_cs : '',
    recap_en: typeof o.recap_en === 'string' ? o.recap_en : '',
    attendees: typeof o.attendees === 'number' ? o.attendees : null,
    questions_enabled: o.questions_enabled === true,
    guest_name: typeof o.guest_name === 'string' ? o.guest_name : '',
    certificate_enabled: o.certificate_enabled === true,
    transfer_enabled: o.transfer_enabled === true,
  };
}

/** Dotazy pro hosta se sbírají jen do začátku akce (EVT-044). */
export function questionsOpen(extras: Pick<EventExtras, 'questions_enabled'>, startsAt: string): boolean {
  return extras.questions_enabled && isFuture(startsAt);
}

/**
 * Předání vstupenky (EVT-047): zapnuté u akce, platná nebo nezaplacená registrace, neodbavená, akce ještě nezačala
 * a nevyžaduje osobní souhlas s focením (ten za nového držitele nikdo udělit nemůže).
 */
export function canTransfer(
  ticket: { status: string; checked_in_at: string | null; event: { starts_at: string; registration_rules: { require_photo_consent?: boolean } } },
  extras: Pick<EventExtras, 'transfer_enabled'>,
): boolean {
  return (
    extras.transfer_enabled &&
    (ticket.status === 'confirmed' || ticket.status === 'pending_payment') &&
    !ticket.checked_in_at &&
    isFuture(ticket.event.starts_at) &&
    !ticket.event.registration_rules.require_photo_consent
  );
}

/** Potvrzení o účasti (EVT-046): jen po odbavení na místě a se zapnutou volbou u akce. */
export function canCertificate(ticket: { status: string; checked_in_at: string | null }, extras: Pick<EventExtras, 'certificate_enabled'>): boolean {
  return extras.certificate_enabled && ticket.status === 'confirmed' && !!ticket.checked_in_at;
}
