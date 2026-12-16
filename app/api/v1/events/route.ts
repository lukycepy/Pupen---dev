import { publicApi } from '@/lib/public-api';
import { getReaderSupabase, listEvents } from '@/lib/public-content';
import { getPublicBaseUrl } from '@/lib/public-base-url';

export const dynamic = 'force-dynamic';

/** Jen to, co vidí anonymní návštěvník (RLS bez cookies). */
export async function GET(req: Request) {
  return publicApi(req, async () => {
    const events = await listEvents({ client: await getReaderSupabase({ withSession: false }), limit: 100 });
    return events.map((e) => ({ slug: e.slug, title_cs: e.title_cs, title_en: e.title_en, type: e.event_type, starts_at: e.starts_at, ends_at: e.ends_at, location: e.location_name, status: e.status, url: `${getPublicBaseUrl()}/cs/akce/${e.slug}` }));
  });
}
