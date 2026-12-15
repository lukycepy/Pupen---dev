import { NextResponse } from 'next/server';
import { z } from 'zod';
import { CALENDAR_MODULE, CALENDAR_SOURCES_BUCKET } from '@/lib/calendar';
import { getModuleAccess, getReaderSupabase } from '@/lib/public-content';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'private, no-store, max-age=0', 'X-Robots-Tag': 'noindex' };

type Params = { params: Promise<{ importId: string }> };

/**
 * Zdrojový soubor importu (PDF harmonogramu / .ics) u vytěžené položky (CAL-026).
 * Nejdřív se přes anon klíč a JWT návštěvníka (RLS) ověří, že vidí aspoň jednu položku z tohoto importu
 * se zdrojovým souborem. Teprve pak service role vytvoří podepsaný odkaz na 60 s (vědomá výjimka
 * z pravidla 7 jako u dokumentů členské sekce: ven jde jen soubor, který RLS čtenáři zpřístupnila).
 */
export async function GET(_req: Request, { params }: Params) {
  const { importId } = await params;
  if (!z.string().uuid().safeParse(importId).success) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: NO_STORE });
  try {
    const reader = await getReaderSupabase();
    if (!reader) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: NO_STORE });
    // Správce modulu vidí položky i se skrytým modulem (RLS has_module_permission), ostatní jen při čitelném modulu.
    const { data: visible, error } = await reader.from('calendar_entries').select('id').eq('import_id', importId).eq('has_source_file', true).limit(1);
    if (error) throw error;
    if (!visible?.length) {
      const access = await getModuleAccess(CALENDAR_MODULE, reader);
      return NextResponse.json({ error: access === 'login' ? 'unauthorized' : 'not_found' }, { status: access === 'login' ? 401 : 404, headers: NO_STORE });
    }
    const admin = getServerSupabase();
    const { data: row, error: importError } = await admin.from('calendar_imports').select('file_path, file_name').eq('id', importId).maybeSingle();
    if (importError) throw importError;
    if (!row?.file_path) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: NO_STORE });
    const { data: signed, error: signError } = await admin.storage
      .from(CALENDAR_SOURCES_BUCKET)
      .createSignedUrl(row.file_path, 60, { download: typeof row.file_name === 'string' ? row.file_name : true });
    if (signError || !signed?.signedUrl) throw signError ?? new Error('sign failed');
    return NextResponse.redirect(signed.signedUrl, { status: 302, headers: NO_STORE });
  } catch (error) {
    console.error('[calendar/sources]', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'server_error' }, { status: 500, headers: NO_STORE });
  }
}
