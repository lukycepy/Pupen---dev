import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { getPdfFonts } from '@/lib/pdf/fonts';
import { formatDateTimePrague } from '@/lib/time/prague';
import { BODY_LABELS, THRESHOLD_LABELS, type FormalVoteRow, type VoteTally } from '@/lib/voting/votes';

export type VotePdfInput = {
  vote: FormalVoteRow;
  tally: VoteTally;
  ballots: Array<{ voterName: string; option: string; weight: number; representedNames: string[]; castAt: string }>;
  proxies: Array<{ grantorName: string; proxyName: string; createdAt: string; revokedAt: string | null }>;
  fingerprint: string;
  proxyRules: { deadlineHours: number; maxProxies: number };
  generatedBy: string;
};

const A4: [number, number] = [595.28, 841.89];
const MARGIN = 48;

/** PDF protokol o výsledku hlasování (výsledek, kvórum, jmenovitý seznam hlasů, plné moci, otisk). */
export async function buildVoteResultPdf(input: VotePdfInput) {
  const doc = await PDFDocument.create();
  const { font, fontBold } = await getPdfFonts(doc);
  const black = rgb(0, 0, 0);
  const gray = rgb(0.4, 0.4, 0.4);
  const green = rgb(0.08, 0.6, 0.26);
  const red = rgb(0.75, 0.1, 0.1);

  let page: PDFPage = doc.addPage(A4);
  let y = A4[1] - MARGIN;
  const maxW = A4[0] - MARGIN * 2;

  const safe = (f: PDFFont, s: string) => {
    try {
      f.widthOfTextAtSize(s, 10);
      return s;
    } catch {
      return s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7E]/g, '?');
    }
  };
  const wrap = (f: PDFFont, text: string, size: number, width: number) => {
    const out: string[] = [];
    for (const para of String(text || '').split(/\n/)) {
      let line = '';
      for (const w of para.split(/\s+/).filter(Boolean)) {
        const next = line ? `${line} ${w}` : w;
        if (f.widthOfTextAtSize(safe(f, next), size) > width && line) {
          out.push(line);
          line = w;
        } else line = next;
      }
      out.push(line);
    }
    return out;
  };
  const ensure = (h: number) => {
    if (y - h < MARGIN + 20) {
      page = doc.addPage(A4);
      y = A4[1] - MARGIN;
    }
  };
  const text = (s: string, opts: { size?: number; bold?: boolean; color?: ReturnType<typeof rgb>; x?: number; width?: number } = {}) => {
    const size = opts.size ?? 10;
    const f = opts.bold ? fontBold : font;
    for (const line of wrap(f, s, size, opts.width ?? maxW)) {
      ensure(size + 4);
      page.drawText(safe(f, line), { x: opts.x ?? MARGIN, y, size, font: f, color: opts.color ?? black });
      y -= size + 4;
    }
  };
  const gap = (h = 8) => {
    y -= h;
  };

  const v = input.vote;
  const t = input.tally;
  const dt = (s: string | null | undefined) => (s ? formatDateTimePrague(s, 'cs') : '—');
  const optLabel = (key: string) => v.options.find((o) => o.key === key)?.label || key;

  page.drawRectangle({ x: 0, y: A4[1] - 6, width: A4[0], height: 6, color: green });
  text('Studentský spolek Pupen, z.s.', { size: 9, color: gray });
  text('Protokol o výsledku hlasování', { size: 18, bold: true });
  gap(4);
  text(v.title, { size: 14, bold: true });
  if (v.description) text(v.description, { size: 10, color: gray });
  gap();

  text(`Orgán / forma: ${BODY_LABELS[v.body]?.cs || v.body}`);
  text(`Hlasování: ${dt(v.starts_at)} – ${dt(v.ends_at)}`);
  text(`Stav: ${v.status === 'closed' ? 'uzavřeno' : v.status === 'cancelled' ? 'zrušeno' : v.status === 'published' ? 'probíhá / průběžný výsledek' : 'koncept'}${v.closed_at ? ` (${dt(v.closed_at)})` : ''}`);
  text(
    `Kvórum: ${v.quorum_type === 'percent' ? `${v.quorum_value} % oprávněných` : v.quorum_type === 'absolute' ? `${v.quorum_value} hlasů` : 'bez kvóra'} · Pravidlo přijetí: ${THRESHOLD_LABELS[v.approval_threshold]?.cs || v.approval_threshold}`,
  );
  text(`Zastupování: ${v.allow_proxy ? `povoleno (plnou moc lze udělit nejpozději ${input.proxyRules.deadlineHours} h před začátkem, max. ${input.proxyRules.maxProxies} zastoupených na zmocněnce)` : 'nepovoleno'}`);
  gap();

  text('Výsledek', { size: 13, bold: true, color: green });
  text(`Oprávněných voličů: ${t.eligible} · Odevzdaných hlasovacích lístků: ${t.ballots} · Hlasů celkem (vč. zastoupených): ${t.participation}`);
  text(`Potřebné kvórum: ${t.quorum_required} · Usnášeníschopnost: ${t.quorum_met ? 'ANO' : 'NE'}`, { bold: true, color: t.quorum_met ? green : red });
  gap(4);
  for (const o of v.options) {
    const n = Number(t.counts?.[o.key] || 0);
    const pct = t.participation ? ((n / t.participation) * 100).toFixed(1) : '0.0';
    text(`• ${o.label}: ${n} (${pct} %)`, { x: MARGIN + 10 });
  }
  gap(4);
  const verdict =
    v.approval_threshold === 'plurality'
      ? t.passed && t.leader
        ? `Zvolena možnost: ${optLabel(t.leader)}`
        : 'Výsledek nerozhodnut (rovnost hlasů nebo nesplněné kvórum)'
      : t.passed
        ? `Návrh byl PŘIJAT (${optLabel(v.approval_option_key || 'yes')}).`
        : 'Návrh NEBYL přijat.';
  text(verdict, { size: 12, bold: true, color: t.passed ? green : red });
  gap();

  text('Jmenovitý záznam hlasů', { size: 13, bold: true, color: green });
  if (!input.ballots.length) text('Žádné hlasy.', { color: gray });
  for (const b of input.ballots) {
    const repr = b.representedNames.length ? ` – zastupuje: ${b.representedNames.join(', ')}` : '';
    text(`${dt(b.castAt)} · ${b.voterName} · ${b.option} · váha ${b.weight}${repr}`, { size: 9 });
  }
  gap();

  text('Plné moci', { size: 13, bold: true, color: green });
  if (!input.proxies.length) text('Žádné plné moci.', { color: gray });
  for (const p of input.proxies) {
    text(`${p.grantorName} → ${p.proxyName} (udělena ${dt(p.createdAt)}${p.revokedAt ? `, odvolána ${dt(p.revokedAt)}` : ''})`, { size: 9 });
  }
  gap();

  text(`Otisk hlasů (SHA-256): ${input.fingerprint}`, { size: 8, color: gray });
  text(`Vygenerováno ${dt(new Date().toISOString())} · ${input.generatedBy} · systém Pupen`, { size: 8, color: gray });

  const pages = doc.getPages();
  pages.forEach((p, i) => p.drawText(`${i + 1} / ${pages.length}`, { x: A4[0] - MARGIN - 30, y: 24, size: 8, font, color: gray }));

  return Buffer.from(await doc.save());
}
