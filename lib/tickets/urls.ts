import { getPublicBaseUrl } from '@/lib/public-base-url';

/** URL PDF vstupenky. Bez Node závislostí → lze importovat i z klientských komponent. */
export function buildTicketPdfUrl(token: string, lang: 'cs' | 'en' = 'cs') {
  return `${getPublicBaseUrl()}/api/rsvp/ticket-pdf?token=${encodeURIComponent(token)}&lang=${encodeURIComponent(lang)}`;
}
