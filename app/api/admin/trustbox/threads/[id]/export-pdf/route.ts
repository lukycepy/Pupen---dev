import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabase-server';
import { requireTrustBoxAdmin } from '@/lib/server-auth';
import { BRAND, BrandDocument, MARGIN, documentCode, drawSafeText } from '@/lib/pdf/brandLayout';
import { logTrustBoxAudit } from '@/lib/trustbox/audit';


interface TrustBoxThreadExportRow {
  id?: string | number | null;
  status?: string | null;
  priority?: string | null;
  category?: string | null;
  subject?: string | null;
  allow_followup?: boolean | null;
  allow_forward_to_faculty?: boolean | null;
  created_at?: string | null;
  last_activity_at?: string | null;
  anonymized_at?: string | null;
}

interface TrustBoxMessageExportRow {
  author_type?: string | null;
  author_name?: string | null;
  body?: string | null;
  created_at?: string | null;
}

interface TrustBoxAttachmentExportRow {
  original_name?: string | null;
  content_type?: string | null;
  size_bytes?: number | string | null;
  created_at?: string | null;
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Error';
}

function cleanText(input: unknown, fallback = '—') {
  const s = String(input ?? '').replace(/\u0000/g, '').trim();
  if (!s) return fallback;
  return s.replace(/\s+/g, ' ').trim();
}

function fmt(value: unknown) {
  try {
    return new Date(String(value)).toLocaleString();
  } catch {
    return '';
  }
}

function sanitizeFilePart(value: string) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/(^_|_$)/g, '')
    .slice(0, 80);
}

function mapTrustBoxStatus(status: unknown) {
  const s = String(status || '').trim();
  if (s === 'new') return 'Nové';
  if (s === 'in_review') return 'V řešení';
  if (s === 'waiting_for_info') return 'Čeká na doplnění';
  if (s === 'resolved') return 'Vyřešeno';
  if (s === 'archived') return 'Archivováno';
  return s || '—';
}

function mapTrustBoxPriority(priority: unknown) {
  const p = String(priority || '').trim();
  if (p === 'normal') return 'Normální';
  if (p === 'urgent') return 'Urgentní';
  return p || '—';
}

function mapTrustBoxCategory(category: unknown) {
  const c = String(category || '').trim();
  if (c === 'other') return 'Jiné';
  return c || '—';
}

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireTrustBoxAdmin(req);
    const isSuperadmin = auth.isSuperadmin;
    const { id } = await params;
    const threadId = String(id || '').trim();
    if (!threadId) return NextResponse.json({ error: 'Missing id' }, { status: 400 });
    const url = new URL(req.url);
    const includePii = url.searchParams.get('include_pii') === '1';
    const reason = String(url.searchParams.get('reason') || '').trim();
    const piiAllowed = includePii && isSuperadmin;
    if (includePii && !piiAllowed) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    if (piiAllowed && reason.length < 10) return NextResponse.json({ error: 'Reason required' }, { status: 400 });

    const supabase = getServerSupabase();

    const thrRes = await supabase
      .from('trust_box_threads')
      .select('id,status,priority,category,subject,allow_followup,allow_forward_to_faculty,created_at,last_activity_at,anonymized_at')
      .eq('id', threadId)
      .maybeSingle<TrustBoxThreadExportRow>();
    if (thrRes.error) throw thrRes.error;
    const thread = thrRes.data;
    if (!thread) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const msgsRes = await supabase
      .from('trust_box_messages')
      .select('author_type,author_name,body,created_at')
      .eq('thread_id', threadId)
      .order('created_at', { ascending: true });
    if (msgsRes.error) throw msgsRes.error;
    const messages: TrustBoxMessageExportRow[] = Array.isArray(msgsRes.data) ? msgsRes.data : [];

    const atRes = await supabase
      .from('trust_box_attachments')
      .select('original_name,content_type,size_bytes,created_at')
      .eq('thread_id', threadId)
      .order('created_at', { ascending: true });
    if (atRes.error) throw atRes.error;
    const attachments: TrustBoxAttachmentExportRow[] = Array.isArray(atRes.data) ? atRes.data : [];

    const issuedAt = new Date();
    const code = documentCode('SD', `${String(thread.id)}|${issuedAt.toISOString().slice(0, 10)}`);
    const b = await BrandDocument.create({ title: 'Schránka důvěry – export vlákna', subject: String(thread.subject || '') });
    b.title({ eyebrow: 'Schránka důvěry · důvěrné', title: thread.subject ? String(thread.subject) : 'Export vlákna', subtitle: 'Export vlákna podnětu pro interní potřebu spolku.' });
    b.metaBox(
      [
        { label: 'ID vlákna', value: String(thread.id) },
        { label: 'Kategorie', value: mapTrustBoxCategory(thread.category) },
        { label: 'Stav', value: mapTrustBoxStatus(thread.status) },
        { label: 'Priorita', value: mapTrustBoxPriority(thread.priority) },
        { label: 'Vytvořeno', value: fmt(thread.created_at) },
        { label: 'Poslední aktivita', value: fmt(thread.last_activity_at) },
      ],
      3,
    );
    b.keyValues(
      [
        { label: 'Export vytvořil', value: String(auth.user.email || auth.user.id) },
        { label: 'Exportováno', value: fmt(issuedAt.toISOString()) },
        { label: 'Anonymizováno', value: thread.anonymized_at ? fmt(thread.anonymized_at) : '' },
      ].filter((r) => r.value),
    );

    b.section('Zprávy', messages.length ? `${messages.length} celkem` : undefined);
    if (!messages.length) b.emptyState('Vlákno neobsahuje žádné zprávy');
    for (const m of messages) {
      const type = String(m.author_type || '').toLowerCase();
      const who =
        type === 'reporter' ? 'Nahlašující' : type === 'internal' ? `Interní poznámka${m.author_name ? ` (${String(m.author_name)})` : ''}` : `Admin${m.author_name ? ` (${String(m.author_name)})` : ''}`;
      b.ensure(44);
      const tone = type === 'reporter' ? BRAND.wheat : type === 'internal' ? BRAND.muted : BRAND.green;
      b.page.drawRectangle({ x: MARGIN, y: b.y - 3, width: 3, height: 12, color: tone });
      drawSafeText(b.page, b.fontBold, who, { x: MARGIN + 9, y: b.y, size: 9, color: BRAND.ink });
      drawSafeText(b.page, b.font, fmt(m.created_at), { x: MARGIN, y: b.y, size: 8.5, color: BRAND.muted, align: 'right', width: b.contentWidth });
      b.y -= 16;
      b.paragraph(cleanText(String(m.body || '').slice(0, 6000), '—'), { size: 10, indent: 9 });
      b.gap(8);
    }

    b.section('Přílohy');
    b.table(
      [
        { header: 'Soubor', width: 3, bold: true },
        { header: 'Typ', width: 1.6 },
        { header: 'Velikost', width: 0.9, align: 'right' },
      ],
      attachments.slice(0, 60).map((a) => [String(a.original_name || ''), String(a.content_type || ''), `${Math.round(Number(a.size_bytes || 0) / 1024)} kB`]),
      { emptyTitle: 'Bez příloh' },
    );

    const pdfBytes = await b.save({ code, issuedAt, statement: 'Důvěrný dokument Schránky důvěry spolku Pupen – nešiřte mimo oprávněné osoby.' });
    const date = (() => {
      try {
        return new Date(String(thread.created_at || new Date().toISOString())).toISOString().slice(0, 10);
      } catch {
        return new Date().toISOString().slice(0, 10);
      }
    })();
    const subjectPart = sanitizeFilePart(String(thread.subject || 'Schranka_duvery'));
    const base = `Schranka_duvery_${subjectPart || 'Podnet'}-Pupen_${date}`;
    const utf8 = `${base}.pdf`;
    const ascii = `${base}.pdf`;
    await logTrustBoxAudit({
      req,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email || null,
      action: 'ADMIN_EXPORT_PDF',
      threadId,
      piiAccessed: piiAllowed,
      reason: piiAllowed ? reason : undefined,
    });
    return new NextResponse(Buffer.from(pdfBytes), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(utf8)}`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error: unknown) {
    return NextResponse.json({ error: getErrorMessage(error) }, { status: 500 });
  }
}
