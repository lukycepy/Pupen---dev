import { buildEventsIcsResponse } from '@/lib/calendar/events-feed';

export const runtime = 'nodejs';

/**
 * Veřejný iCal feed nadcházejících akcí spolku pro odběr v Google/Apple Calendar.
 * GET /api/events/ical?lang=cs|en – akce od 30 dnů zpět dál (bez akcí jen pro členy).
 */
export async function GET(req: Request) {
  return buildEventsIcsResponse(req, { sinceDays: 30 });
}
