import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { csvCell } from '@/lib/members-admin-server';
import { getServerSupabase } from '@/lib/supabase-server';
import { buildXlsx } from '@/lib/xlsx-mini';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Prezenční listina aktivních členů (`?format=csv|xlsx`): jen jméno, číslo člena a prázdný sloupec pro podpis,
 * bez e-mailů, telefonů a zdravotních údajů. Oprávnění members/view, každý export jde do auditu.
 */
export async function GET(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'members', 'view');
    const format = new URL(req.url).searchParams.get('format') === 'xlsx' ? 'xlsx' : 'csv';
    const { data, error } = await getServerSupabase()
      .from('profiles')
      .select('full_name, member_card_token')
      .eq('is_member', true)
      .eq('is_active', true)
      .order('full_name', { ascending: true })
      .limit(5000);
    if (error) throw error;
    const rows = (data ?? []).map((p, i) => [String(i + 1), (p.full_name as string) || '', `P-${String(p.member_card_token ?? '').replace(/[^a-z0-9]/gi, '').slice(0, 8).toUpperCase()}`, '']);
    const table = [['Č.', 'Jméno a příjmení', 'Číslo člena', 'Podpis'], ...rows];
    await logAdminAction(ctx, { action: 'member.attendance_exported', targetType: 'profile', details: { format, rows: rows.length } });
    const date = new Date().toISOString().slice(0, 10);
    if (format === 'xlsx') {
      return new NextResponse(new Uint8Array(buildXlsx(table, 'Prezenční listina')), {
        headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="prezencni-listina-${date}.xlsx"`, ...NO_STORE_HEADERS },
      });
    }
    return new NextResponse(`﻿${table.map((r) => r.map(csvCell).join(';')).join('\r\n')}\r\n`, {
      headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="prezencni-listina-${date}.csv"`, ...NO_STORE_HEADERS },
    });
  } catch (error) {
    return authErrorResponse(error, 'admin/members/attendance-export');
  }
}
