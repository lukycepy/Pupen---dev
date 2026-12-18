import { NextResponse } from 'next/server';
import { authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { uuidSchema } from '@/lib/admin-content-server';
import { ADMIN_REGISTRATION_COLUMNS, customFieldLabel, normalizeCustomFields, type AdminRegistration } from '@/lib/registrations';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Hodnota CSV buňky: uvozovky, a ochrana proti CSV/formula injection (=, +, -, @ na začátku). */
function cell(value: unknown): string {
  let text = value === null || value === undefined ? '' : typeof value === 'boolean' ? (value ? 'ano' : 'ne') : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

/**
 * Export účastníků do CSV (EVT-028). Obsahuje osobní údaje, proto oprávnění 'edit' a zápis do audit logu
 * (SEC-028). UTF-8 s BOM a středníkem, aby se správně otevřel v českém Excelu.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireModulePermission(req, 'events', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const status = new URL(req.url).searchParams.get('status');
    const supabase = getServerSupabase();
    const { data: event, error: eventError } = await supabase.from('events').select('id, slug, title_cs, custom_fields').eq('id', id).maybeSingle();
    if (eventError) throw eventError;
    if (!event) return jsonError('not_found', 404);

    let query = supabase.from('event_registrations').select(ADMIN_REGISTRATION_COLUMNS).eq('event_id', id).order('created_at').limit(10000);
    if (status && ['confirmed', 'pending_payment', 'waitlist', 'cancelled'].includes(status)) query = query.eq('status', status);
    const { data, error } = await query;
    if (error) throw error;
    const rows = (data ?? []) as AdminRegistration[];
    const fields = normalizeCustomFields(event.custom_fields);
    // Stravovací omezení z členského profilu (alergeny, dieta) pro přihlášené členy; v exportu jen sloupec navíc.
    const userIds = [...new Set(rows.map((r) => r.user_id).filter((u): u is string => !!u))];
    const diet = new Map<string, string>();
    if (userIds.length) {
      const { data: prof } = await supabase.from('profiles').select('id, dietary').in('id', userIds).not('dietary', 'is', null);
      for (const p of prof ?? []) if (p.dietary) diet.set(p.id as string, String(p.dietary));
    }

    const header = ['Strava (profil)', 'Jméno', 'E-mail', 'Telefon', 'Stav', 'Platba', 'Částka (Kč)', 'VS', 'Registrace', 'Zaplaceno', 'Odbaveno', 'Souhlas GDPR', 'Míst', 'Doprovod', 'Souhlas s focením', 'Sleva (Kč)', 'K vrácení (Kč)', ...fields.map((f) => customFieldLabel(f, 'cs'))];
    const lines = [header.map(cell).join(';')];
    for (const r of rows) {
      lines.push(
        [
          r.user_id ? diet.get(r.user_id) ?? '' : '',
          r.full_name,
          r.email,
          r.phone,
          r.status,
          r.payment_status,
          Number(r.amount_czk).toFixed(2),
          r.variable_symbol,
          r.created_at,
          r.paid_at,
          r.checked_in_at,
          r.gdpr_consent_at,
          r.seats,
          r.guest_names,
          r.photo_consent,
          Number(r.discount_czk).toFixed(2),
          r.refund_due_czk === null ? '' : Number(r.refund_due_czk).toFixed(2),
          ...fields.map((f) => (r.custom_answers ?? {})[f.id]),
        ]
          .map(cell)
          .join(';'),
      );
    }

    await logAdminAction(ctx, {
      action: 'event_registration.exported',
      targetType: 'event',
      targetId: id,
      details: { format: 'csv', rows: rows.length, status: status ?? 'all' },
    });

    const date = new Date().toISOString().slice(0, 10);
    return new NextResponse(`﻿${lines.join('\r\n')}\r\n`, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="ucastnici-${event.slug}-${date}.csv"`,
        'Cache-Control': 'private, no-store, max-age=0',
      },
    });
  } catch (error) {
    return authErrorResponse(error, 'admin/events/[id]/registrations/export');
  }
}
