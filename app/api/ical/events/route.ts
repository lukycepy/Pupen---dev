import { buildEventsIcsResponse } from '@/lib/calendar/events-feed';

/** Veřejný iCal export všech publikovaných akcí (bez akcí jen pro členy). */
export async function GET(req: Request) {
  return buildEventsIcsResponse(req);
}
