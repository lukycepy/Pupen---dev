import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { csvCell } from '@/lib/members-admin-server';
import { effectiveStatus } from '@/lib/members';
import { mailMode, sendMail } from '@/lib/mailer';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Export evidence členů do CSV (MEM-002, SEC-029). Obsahuje osobní údaje (e-mail, telefon, alergie), proto jen role
 * admin a superadmin s oprávněním members 'edit'; každý export jde do audit logu a vedení (superadmini) dostane
 * e-mailové upozornění (bez dat). Moderátor export nedostane ani s oprávněním.
 */
export async function GET(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'members', 'edit');
    if (ctx.profile.role !== 'admin' && ctx.profile.role !== 'superadmin') return jsonError('forbidden', 403);
    const supabase = getServerSupabase();
    const { data, error } = await supabase
      .from('profiles')
      .select('full_name, email, phone, faculty, study_program, study_year, is_member, membership_status, member_since, member_position, paused_until, tshirt_size, dietary, skills')
      .or('is_member.eq.true,membership_status.not.is.null')
      .order('full_name', { ascending: true })
      .limit(10000);
    if (error) throw error;
    const rows = data ?? [];
    const header = ['Jméno', 'E-mail', 'Telefon', 'Fakulta', 'Studijní program', 'Ročník', 'Stav', 'Člen od', 'Funkce', 'Pozastaveno do', 'Tričko', 'Alergie / strava', 'Dovednosti'];
    const lines = [header.map(csvCell).join(';')];
    for (const r of rows) {
      lines.push([r.full_name, r.email, r.phone, r.faculty, r.study_program, r.study_year, effectiveStatus(r), r.member_since, r.member_position, r.paused_until, r.tshirt_size, r.dietary, (r.skills as string[] | null)?.join(', ')].map(csvCell).join(';'));
    }
    await logAdminAction(ctx, { action: 'member.exported', targetType: 'profile', details: { format: 'csv', rows: rows.length } });

    // Upozornění vedení: chyba doručení export nezablokuje, ale zaloguje se.
    if (mailMode() !== 'none') {
      try {
        const { data: leaders } = await supabase.from('profiles').select('email').eq('role', 'superadmin').eq('is_active', true);
        const to = (leaders ?? []).map((l) => l.email as string).filter(Boolean);
        if (to.length) {
          await sendMail({
            to,
            subject: 'Pupen: export evidence členů',
            text: `Správce ${ctx.profile.email} právě exportoval evidenci členů (${rows.length} záznamů, CSV s osobními údaji).\n\nPokud o exportu nevíte, zkontrolujte Admin → Dashboard → Audit log a změňte přístupy.\n\nStudentský spolek Pupen`,
          });
        }
      } catch (mailError) {
        console.error('[admin/members/export] Upozornění vedení se nepodařilo odeslat:', mailError instanceof Error ? mailError.message : mailError);
      }
    }
    const date = new Date().toISOString().slice(0, 10);
    return new NextResponse(`﻿${lines.join('\r\n')}\r\n`, {
      headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="clenove-${date}.csv"`, ...NO_STORE_HEADERS },
    });
  } catch (error) {
    return authErrorResponse(error, 'admin/members/export');
  }
}
