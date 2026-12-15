import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { addDays, CALENDAR_ENTRY_COLUMNS, dateWarnings, eventToItem, isValidDay, pragueToIso, todayPrague } from '@/lib/calendar';
import { effectiveAccess } from '@/lib/rbac';
import { getServerSupabase } from '@/lib/supabase-server';
import { entryColumns, entrySchema } from '../schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const EVENT_LAYER_COLUMNS = 'id, slug, title_cs, title_en, description_cs, description_en, location_name, starts_at, ends_at, visibility';

function isUniqueViolation(error: unknown) {
  return (error as { code?: string } | null)?.code === '23505';
}

/**
 * Položky kalendáře v rozsahu ?from=&to= (všechny audience, včetně interních) a akce z modulu Akce jako vrstva.
 * Bez rozsahu: 2 měsíce zpět až 14 měsíců dopředu.
 */
export async function GET(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'calendar', 'view');
    const url = new URL(req.url);
    const today = todayPrague();
    const fromParam = url.searchParams.get('from') ?? '';
    const toParam = url.searchParams.get('to') ?? '';
    const from = isValidDay(fromParam) ? fromParam : addDays(today, -62);
    const to = isValidDay(toParam) && toParam >= from && toParam <= addDays(from, 800) ? toParam : addDays(from, 480);
    const fromIso = pragueToIso(from, '00:00');
    const toIso = pragueToIso(addDays(to, 1), '00:00');
    const supabase = getServerSupabase();
    const [entries, events] = await Promise.all([
      supabase
        .from('calendar_entries')
        .select(CALENDAR_ENTRY_COLUMNS)
        .or(`and(all_day.eq.false,starts_at.lt."${toIso}",or(starts_at.gte."${fromIso}",ends_at.gte."${fromIso}")),and(all_day.eq.true,start_date.lte.${to},end_date.gte.${from})`)
        .order('created_at')
        .limit(3000),
      supabase
        .from('events')
        .select(EVENT_LAYER_COLUMNS)
        .is('deleted_at', null)
        .neq('status', 'draft')
        .neq('status', 'cancelled')
        .lt('starts_at', toIso)
        .or(`starts_at.gte."${fromIso}",ends_at.gte."${fromIso}"`)
        .limit(500),
    ]);
    if (entries.error) throw entries.error;
    // Chybějící tabulka akcí nebo jiná chyba vrstvy nesmí shodit kalendář.
    if (events.error) console.error('[admin/calendar] events layer:', events.error.message);
    const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'cs';
    return NextResponse.json(
      {
        from,
        to,
        entries: entries.data ?? [],
        events: (events.error ? [] : events.data ?? []).map((e) =>
          eventToItem(
            {
              id: String(e.id),
              slug: String(e.slug),
              title_cs: String(e.title_cs ?? ''),
              title_en: String(e.title_en ?? ''),
              description_cs: String(e.description_cs ?? ''),
              description_en: String(e.description_en ?? ''),
              location_name: typeof e.location_name === 'string' ? e.location_name : null,
              starts_at: String(e.starts_at),
              ends_at: typeof e.ends_at === 'string' ? e.ends_at : null,
              visibility: String(e.visibility ?? 'public'),
            },
            lang,
          ),
        ),
        canEdit: effectiveAccess(ctx.profile, 'calendar') === 'edit',
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return authErrorResponse(error, 'admin/calendar/entries');
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'calendar', 'edit');
    const parsed = entrySchema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const { data, error } = await getServerSupabase()
      .from('calendar_entries')
      .insert({ ...entryColumns(parsed.data), created_by: ctx.user.id })
      .select(CALENDAR_ENTRY_COLUMNS)
      .single();
    if (error) {
      if (isUniqueViolation(error)) return jsonError('duplicate', 409);
      throw error;
    }
    await logAdminAction(ctx, {
      action: 'calendar.entry_created',
      targetType: 'calendar_entry',
      targetId: data.id,
      newValue: { title_cs: parsed.data.title_cs, start_day: parsed.data.start_day, audience: parsed.data.audience },
    });
    return NextResponse.json(
      { item: data, warnings: dateWarnings(parsed.data.start_day, parsed.data.end_day, todayPrague()) },
      { status: 201, headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return authErrorResponse(error, 'admin/calendar/entries');
  }
}
