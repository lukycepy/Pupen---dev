import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabase-server';
import { requireMember } from '@/lib/server-auth';
import { guardPublicGet } from '@/lib/public-post-guard';
import { BRAND, BrandDocument, documentCode } from '@/lib/pdf/brandLayout';

function cleanText(input: any, fallback = '-') {
  const s = String(input ?? '').replace(/\u0000/g, '').trim();
  if (!s) return fallback;
  return s.replace(/\s+/g, ' ').trim();
}

export async function GET(req: Request) {
  try {
    const { user } = await requireMember(req);
    const g = await guardPublicGet(req, {
      keyPrefix: `gdpr_export_pdf:${user.id}`,
      windowMs: 60 * 60 * 1000,
      max: 5,
      tooManyMessage: 'Příliš mnoho požadavků. Zkuste to prosím později.',
    });
    if (!g.ok) return g.response;

    const supabase = getServerSupabase();

    const profileRes = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle();
    const profile = profileRes.data || {};

    const fullName = `${cleanText(profile.first_name, '')} ${cleanText(profile.last_name, '')}`.trim() || '-';
    const createdAt = profile.created_at || user.created_at || Date.now();
    const issuedAt = new Date();
    const code = documentCode('GD', `${user.id}|${issuedAt.toISOString().slice(0, 10)}`);
    const b = await BrandDocument.create({ title: 'GDPR výpis dat', subject: 'Výpis osobních údajů' });
    b.title({ eyebrow: 'GDPR', title: 'Výpis osobních údajů', subtitle: 'Souhrn údajů, které o vás spolek eviduje (čl. 15 GDPR).' });
    b.metaBox(
      [
        { label: 'Kód výpisu', value: code },
        { label: 'Datum vystavení', value: issuedAt.toLocaleDateString('cs-CZ', { timeZone: 'Europe/Prague' }) },
        { label: 'Subjekt údajů', value: fullName },
      ],
      3,
    );
    b.section('Základní údaje');
    b.keyValues([
      { label: 'ID uživatele', value: user.id },
      { label: 'E-mail', value: cleanText(user.email, '-') },
      { label: 'Jméno', value: fullName },
      { label: 'Telefon', value: cleanText(profile.phone, '-') },
      { label: 'Účet vytvořen', value: new Date(createdAt).toLocaleString('cs-CZ', { timeZone: 'Europe/Prague' }) },
    ]);
    b.section('Role a členství');
    b.keyValues([
      { label: 'Administrátor', value: profile.is_admin ? 'Ano' : 'Ne' },
      { label: 'Členské číslo', value: cleanText(profile.member_number || profile.member_no, '-') },
    ]);
    b.paragraph('Úplný strojově čitelný export (JSON) lze stáhnout v členské sekci. Žádosti o opravu nebo výmaz údajů zasílejte na info@pupen.org.', {
      size: 9,
      color: BRAND.muted,
    });
    b.gap(6);
    b.signatureBlock({ code, issuedAt, rightLabel: 'Správce údajů', signer: 'Studentský spolek Pupen, z.s.' });

    try {
      await supabase.from('admin_logs').insert([
        {
          admin_email: user.email || 'system',
          admin_name: 'GDPR Export PDF',
          action: 'EXPORT_DOWNLOAD',
          target_id: user.id,
          details: { format: 'pdf', type: 'gdpr_summary', exportedBy: user.id },
        },
      ]);
    } catch {}

    const pdfBytes = await b.save({ code, issuedAt, statement: 'Výpis vydal správce osobních údajů Studentský spolek Pupen, z.s.; dokument je určen pouze subjektu údajů.' });

    const date = new Date().toISOString().slice(0, 10);
    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="pupen_gdpr_export_${date}.pdf"`,
      },
    });

  } catch (e: any) {
    const status = e?.message === 'Unauthorized' ? 401 : e?.message === 'Forbidden' ? 403 : 500;
    return NextResponse.json({ error: e?.message || 'Error' }, { status });
  }
}
