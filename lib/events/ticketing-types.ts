/** Typy a konstanty pokročilého ticketingu (bezpečné i pro klientské komponenty). */

export const EVENT_LIFECYCLE = ['draft', 'planned', 'open', 'sold_out', 'ended', 'cancelled'] as const;
export type EventLifecycle = (typeof EVENT_LIFECYCLE)[number];

/** Povolené přechody stavového automatu (ruční změna v adminu). */
export const LIFECYCLE_TRANSITIONS: Record<EventLifecycle, EventLifecycle[]> = {
  draft: ['planned', 'open', 'cancelled'],
  planned: ['draft', 'open', 'cancelled'],
  open: ['sold_out', 'ended', 'cancelled', 'planned'],
  sold_out: ['open', 'ended', 'cancelled'],
  ended: [],
  cancelled: ['draft'],
};

export type EventTicketingSettings = {
  lifecycle_status: EventLifecycle | null;
  member_capacity: number | null;
  public_capacity: number | null;
  member_price_czk: number | null;
  public_price_czk: number | null;
  early_access_until: string | null;
  team_registration_enabled: boolean;
  team_min_size: number | null;
  team_max_size: number | null;
  plus_one_enabled: boolean;
  self_cancel_enabled: boolean;
  cancel_deadline_hours: number;
  self_transfer_enabled: boolean;
  payment_due_days: number | null;
  waitlist_auto_enabled: boolean;
  waitlist_offer_hours: number;
  reminders_enabled: boolean;
};

