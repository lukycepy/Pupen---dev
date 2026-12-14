import { escapeHtml } from '@/lib/block-page';

/** E-mail správci se žádostí o přidání IP. Všechny údaje od žadatele se čistí a escapují. */

type IpRequest = {
  ip: string;
  name: string;
  contact: string;
  reason: string;
  lang: 'cs' | 'en';
  userAgent: string;
  adminUrl: string;
  at: Date;
};

// Řídicí a neviditelné znaky (vč. otáčení směru textu) by šly zneužít k podvržení řádků v e-mailu.
const oneLine = (value: string) => value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ').trim();

export function buildIpRequestMail(input: IpRequest) {
  const when = new Intl.DateTimeFormat('cs-CZ', { dateStyle: 'medium', timeStyle: 'medium', timeZone: 'Europe/Prague' }).format(input.at);
  const reason = input.reason.split(/\r\n|\r|\n|\p{Zl}|\p{Zp}/u).map(oneLine).filter(Boolean);
  const rows: [string, string][] = [
    ['IP adresa', input.ip],
    ['Jméno / přezdívka', oneLine(input.name)],
    ['Kontakt', oneLine(input.contact) || '(neuveden)'],
    ['Čas požadavku', `${when} (${input.at.toISOString()})`],
    ['Jazyk stránky', input.lang],
    ['Prohlížeč', oneLine(input.userAgent).slice(0, 300) || '(neuveden)'],
  ];
  const intro = 'Někdo žádá o přístup na sandbox. Jméno, kontakt a důvod zadal sám a nejsou ověřené.';

  return {
    subject: `[Pupen Sandbox] Žádost o přidání IP: ${input.ip}`,
    text: [
      intro,
      '',
      ...rows.map(([label, value]) => `${label}: ${value}`),
      '',
      'Důvod:',
      ...(reason.length ? reason.map((line) => `  > ${line}`) : ['  (neuveden)']),
      '',
      `Schválit v administraci (Nastavení & moduly → IP whitelist): ${input.adminUrl}`,
    ].join('\n'),
    html: `<!DOCTYPE html><html lang="cs"><body style="font-family:Arial,sans-serif;color:#000;background:#fff">
<p>${escapeHtml(intro)}</p>
<table cellpadding="6" style="border-collapse:collapse;border:2px solid #000">${rows
      .map(([label, value]) => `<tr><th align="left" style="border:1px solid #000">${escapeHtml(label)}</th><td style="border:1px solid #000">${escapeHtml(value)}</td></tr>`)
      .join('')}</table>
<p><strong>Důvod:</strong><br>${reason.length ? reason.map(escapeHtml).join('<br>') : '(neuveden)'}</p>
<p><a href="${escapeHtml(input.adminUrl)}" style="display:inline-block;padding:12px 20px;background:#16a34a;color:#fff;border-radius:12px;text-decoration:none;font-weight:bold">Otevřít administraci</a></p>
</body></html>`,
  };
}

/** Do audit logu jde jen síť, ne celá adresa (minimalizace osobních údajů). */
export function maskIp(ip: string): string {
  if (/^\d+\.\d+\.\d+\.\d+$/.test(ip)) return ip.replace(/\d+$/, 'x');
  const groups = ip.split('::')[0].split(':').filter(Boolean).slice(0, 3);
  return `${groups.join(':')}::x`;
}
